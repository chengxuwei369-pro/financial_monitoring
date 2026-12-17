// Offline artwork generator. Run with the same playwright-core and Chrome as test:mobile.
import {createRequire} from 'node:module'
import {writeFile} from 'node:fs/promises'
const {chromium}=createRequire(import.meta.url)('playwright-core')
const browser=await chromium.launch({channel:'chrome',headless:true})
try {
  const page=await browser.newPage()
  const layers=await page.evaluate(()=>{
    const {exp,sin,cos,pow,sqrt,abs,min,max}=Math
    function randomizer(seed){
      return ()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
    }
    const ridges=[
      x=>.60-.18*cos(10*x-4.6)-.072*sin(x*18)-.17*x-.26*exp(-((x-.875)**2)*139),
      x=>.63+.13*cos(x*11-1.4)-.53*exp(-((x-.728)**2)*52)+.044*sin(22*x+2),
      x=>.8+.15*sin(x*11-1.3)-.19*cos(10*x-10.25)+.029*cos(25*x-7)-.22*exp(-((x-.81)**2)*110)
    ]

    function ridge(canvas,layer){
      const w=canvas.width=1950,h=canvas.height=500
      const context=canvas.getContext('2d')
      const img=context.createImageData(w,h),data=img.data
      const rnd=randomizer(23+layer)
      for(let i=0;i<w;i++){
        const x=i/w
        const y0=ridges[layer](x)
        const slope=(ridges[layer](x+.001)-y0)*250
        const thickness=.068+.125*(.5+.5*cos(16*x+layer))
        const light=.62+.24*sin(19*x-2.2)+.14*cos(35*x)
        const shine=layer===0?.52:layer===1?.96:.78
        const crest=y0*h
        const scale=sqrt(1+slope*slope)
        const extent=thickness*h*scale
        const shimmer=rnd()*.48+.76
        for(let j=0;j<h;j++){
          const distance=(j-crest)/extent
          const above=distance<0
          const z=abs(distance)
          const random=rnd()
          const dust=pow(random,9)
          const haze=exp(-z*2)
          const intensity=above?.22*haze:exp(-z*1.3)
          const filament=above?0:sin(420*sqrt(z+.02)+x*120+9*sin(24*x+z*8))
          const band=above?0:.81+.21*filament+.36*sin(36*sqrt(z+.025)+15*x+3*cos(x*22))
          const rim=exp(-z*14)
          const grain=pow(random,3)*1.3+pow(random,32)*3
          const scattering=above?max(0,dust-.85)*24*exp(-z*3.5):0
          const luminosity=shine*(.53+light)*(
            intensity*(.32+band*(grain+.34)) + rim*(.95+grain)*shimmer + scattering)
          const k=(j*w+i)*4
          data[k]=min(255,10+luminosity*211)
          data[k+1]=min(255,9+luminosity*135+max(0,luminosity-1)*45)
          data[k+2]=min(255,8+luminosity*52+max(0,luminosity-1.1)*105)
          data[k+3]=above?min(255,(haze*.28+rim*.55+scattering)*255):255
        }
      }
      context.putImageData(img,0,0)
      context.globalCompositeOperation='lighter'
      for(let i=0;i<29000;i++){
        const x=rnd(), r=rnd()
        const y=ridges[layer](x)+(rnd()<.27?-1:1)*r*r*.42
        const radius=(.35+rnd()**8*1.55)
        context.fillStyle='rgba(255,204,121,'+((1-r)*rnd()*.8)+')'
        context.fillRect(x*w,y*h,radius,radius)
      }
    }
    return [0,1,2].map(i=>{
      const c=document.createElement('canvas')
      ridge(c,i)
      return c.toDataURL('image/webp',.83).split(',')[1]
    })
  })
  for(const [i,layer] of layers.entries()){
    await writeFile(new URL('../public/ridge-'+['a','b','c'][i]+'.webp',import.meta.url),Buffer.from(layer,'base64'))
  }
} finally {await browser.close()}
