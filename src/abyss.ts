export function throughGate(noise: string) {
  return `
varying vec2 coord;uniform float t,act;${noise}
void main(){
  vec2 p=coord;float x=p.x,y=p.y;
  float dust=fb(vec2(x*8.,y*5.-t*.024));
  float central=1.-abs(x-.51)*1.78;
  vec3 color=mix(vec3(.40,.047,.054),vec3(.070,.017,.037),smoothstep(.20,.88,y));
  color+=vec3(.44,.12,.057)*exp(-abs(y-.325)*6.)*(.48+dust);
  float orb=length((p-vec2(.54,.425))*vec2(.95,1.48));
  color+=vec3(.68,.17,.045)*exp(-orb*17.);
  color=mix(color,vec3(.19,.042,.046),1.-smoothstep(.045,.047,orb));
  color+=vec3(1.10,.31,.072)*(1.-smoothstep(.0006,.0038,abs(orb-.047)));
  for(int i=0;i<5;i++){
    float fi=float(i);float curve=pow(abs(x-.51)*1.93,1.48);
    float m=fb(vec2(x*(10.+fi*4.)+fi*7.38,fi+1.7));
    float ridge=.32-fi*.047 + curve*(.34+fi*.047) + (m-.50)*(.21+fi*.041);
    float pillar=pow(max(0.,sin(x*(53.+fi*6.)+fi*31.+m*7.)),9.)*(.045+curve*.13);
    ridge+=pillar;
    vec3 rock=mix(vec3(.36,.084,.069),vec3(.047,.017,.029),fi*.23);
    float cuts=abs(sin(x*(54.+fi*6.)+y*(6.+fi)+m*8.));
    rock+=vec3(.085,.019,.013)*(1.-smoothstep(.039,.13,cuts))*smoothstep(.21,.57,m);
    rock+=vec3(.34,.076,.027)*exp(-max(0.,ridge-y)*125.)*(.4+.6*m);
    color=mix(color,rock,1.-smoothstep(ridge-.002,ridge+.002,y));
  }
  float river=(.028+.025*sin(y*58.+fb(p*12.)*2.))*max(0.,1.-y*3.8);
  float channel=1.-smoothstep(.002,.012,abs(x-.51-river));
  color+=vec3(.86,.135,.025)*channel*(1.-smoothstep(.04,.23,y));
  float ember=step(.996,hash(floor(vec2(x*520.,(y-t*.009)*600.))))*(.35+.65*central);
  color+=vec3(1.10,.42,.12)*ember;
  gl_FragColor=vec4(min(color*(.86+act*.065),vec3(2.2)),1.);
}`
}
export function lavaLake(noise: string) {
  return `
varying vec3 w;uniform float t;${noise}
void main(){
  vec2 p=w.xz;
  float ridges=fb(p*.143+vec2(t*.006,0.)),grit=fb(p*.71+vec2(ridges*2.));
  float fault=abs(sin(p.x*.16+p.y*.13+ridges*10.3+grit*.59));
  float seam=1.-smoothstep(.018,.19,fault);
  float bright=pow(max(0.,1.-fault*2.73),3.);
  vec3 ash=mix(vec3(.031,.012,.024),vec3(.135,.025,.034),ridges);
  ash+=vec3(.13,.021,.017)*pow(grit,2.);
  vec3 lava=vec3(.58,.072,.023)*seam*(.43+grit)+vec3(.48,.111,.026)*bright*(.3+.7*ridges);
  gl_FragColor=vec4(ash+lava,1.);
}`
}
export function lightningWall(noise: string) {
  return `
varying vec2 u;uniform float t;${noise}
void main(){
  vec2 p=u;float band=floor(p.x*25.);
  float snap=floor(t*5.8+band*.19);
  float shift=(noise2(vec2(p.y*6.+band*4.,snap))-.5)*.40+(noise2(vec2(p.y*21.+band,snap))-.5)*.17;
  float path=abs(fract(p.x*25.+shift)-.5);float electric=1.-smoothstep(.006,.052,path);
  float charge=smoothstep(.26,.75,noise2(vec2(band,snap)));
  float rim=exp(-p.y*12.)+exp(-(1.-p.y)*23.);
  float glow=exp(-path*12.)*.15;
  gl_FragColor=vec4(.45,.17,.91,(rim*.43+(electric*.70+glow)*charge+.026)*(1.-p.y*.37));
}`
}
