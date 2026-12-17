// Each ridge is rasterized once. Only transforms and a small dust layer
// change while the page is visible. The illustration is independent of prices.
import {$,icon} from './ui.js'

const root=$('dunes'), scene=$('gold'), toggle=$('motion')
const particles=root.querySelector('canvas')
const prefers=matchMedia('(prefers-reduced-motion: reduce)')
let play=true, visible=true, frame=0, time=0, last=0
try{play=localStorage.getItem('horizon')!=='still'}catch{}
const {sin,cos,min}=Math
function randomizer(seed){
  return ()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
}
const rnd=randomizer(100)
const dust=Array.from({length:365},()=>[rnd(),rnd(),rnd()**3,rnd()*6.28])
const ctx=particles.getContext('2d')
particles.width=1600
particles.height=420
function paint(t){
  ctx.clearRect(0,0,1600,420)
  ctx.fillStyle='#ffdf9e'
  for(const [x,y,r,p] of dust){
    ctx.globalAlpha=(.22+.7*r)*(.6+.4*sin(t*.001+p))
    ctx.beginPath()
    ctx.arc((x+.009*cos(t*.00045+p))*1600,((y+1-t*.000017*(r+.45))%1+1)%1*420,.4+1.05*r,0,Math.PI*2)
    ctx.fill()
  }
}
function animate(stamp){
  if(stamp-last>=50){
    time+=min(stamp-last,80)
    paint(time)
    last=stamp
  }
  frame=requestAnimationFrame(animate)
}
function motion(){
  const running=visible && play && !document.hidden && !prefers.matches
  root.classList.toggle('still',!running)
  toggle.hidden=prefers.matches
  toggle.innerHTML='<i>'+icon(play?'pause':'play')+'</i>'
  toggle.title=play?'暂停背景动画':'播放背景动画'
  toggle.setAttribute('aria-label',toggle.title)
  cancelAnimationFrame(frame)
  if(running)frame=requestAnimationFrame(animate)
}
toggle.onclick=()=>{
  play=!play
  try{localStorage.setItem('horizon',play?'moving':'still')}catch{}
  motion()
}
scene.addEventListener('pointermove',e=>{
  if(!play||prefers.matches||e.pointerType==='touch')return
  const rect=scene.getBoundingClientRect()
  root.style.setProperty('--dx',((e.clientX/rect.width-.5)*22)+'px')
  root.style.setProperty('--dy',(((e.clientY-rect.top)/rect.height-.5)*16)+'px')
})
scene.addEventListener('pointerleave',()=>{root.style.removeProperty('--dx');root.style.removeProperty('--dy')})
document.addEventListener('visibilitychange',motion)
prefers.addEventListener('change',motion)
new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;motion()}).observe(scene)
paint(0)
motion()
root.classList.add('ready')
