#!/usr/bin/env bash
set -euo pipefail

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
sglang_image="${SGLANG_IMAGE:-lmsysorg/sglang:latest-cu130}"
model='Qwen/Qwen3-32B'
model_port="${SGLANG_PORT:-30000}"
game_port="${GAME_PORT:-7860}"
game_image="${GAME_IMAGE:-slash-the-abyss}"
model_name='zhanyuan-sglang'
game_name='zhanyuan-game'

if [[ "${1:-}" == '--help' ]]; then
  printf '%s\n' 'Usage: deploy/dgx-spark-sglang.sh [stop]' \
    'Requires Linux on DGX Spark / Ascent GX10, Docker, and NVIDIA Container Toolkit.' \
    'Overrides: SGLANG_IMAGE, SGLANG_PORT, SGLANG_STARTUP_SECONDS, SGLANG_ORACLE_TIMEOUT_MS,' \
    'GAME_HOST, GAME_PORT, GAME_IMAGE.'
  exit 0
fi
if [[ "${1:-}" == 'stop' ]]; then
  docker stop "$game_name" "$model_name"
  exit
fi
if [[ $# -ne 0 ]]; then
  printf '%s\n' 'Unknown argument. Run with --help.' >&2
  exit 2
fi

docker build -t "$game_image" "$root"
docker run -d --rm --name "$model_name" --gpus all --network host --ipc host \
  --ulimit memlock=-1 --ulimit stack=67108864 \
  -e HF_TOKEN --mount type=volume,source=zhanyuan-qwen-weights,target=/root/.cache/huggingface \
  "$sglang_image" python3 -m sglang.launch_server \
  --model-path "$model" --host 127.0.0.1 --port "$model_port" \
  --reasoning-parser qwen3 --attention-backend flashinfer \
  --context-length 4096 --mem-fraction-static 0.75 --max-running-requests 4

base_url="http://127.0.0.1:$model_port"
deadline=$((SECONDS + ${SGLANG_STARTUP_SECONDS:-2700}))
printf 'Waiting for Qwen3-32B at %s (first launch downloads weights).\n' "$base_url"
until [[ "$(curl -fsS --max-time 5 "$base_url/v1/models" 2>/dev/null)" == *"\"$model\""* ]]; do
  if (( SECONDS >= deadline )) || ! docker container inspect "$model_name" >/dev/null 2>&1; then
    printf 'SGLang did not become ready. Check docker logs %s while the container is running.\n' "$model_name" >&2
    exit 1
  fi
  sleep 5
done

# Linux host networking lets both containers reach the same loopback address.
docker run -d --rm --name "$game_name" --network host \
  -e HOST="${GAME_HOST:-127.0.0.1}" -e PORT="$game_port" \
  -e OPENAI_BASE_URL="$base_url/v1" -e OPENAI_MODEL="$model" -e OPENAI_API_KEY=local-sglang \
  -e OPENAI_SGLANG=1 -e SGLANG_ORACLE_TIMEOUT_MS="${SGLANG_ORACLE_TIMEOUT_MS:-45000}" \
  --mount type=volume,source=zhanyuan-hall-of-passes,target=/tmp "$game_image"
printf 'Slash the Abyss: http://127.0.0.1:%s/\n' "$game_port"
