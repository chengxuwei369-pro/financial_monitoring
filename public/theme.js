// Loaded before the stylesheet to restore the saved palette before first paint.
;(() => {
  const key='jinheng.theme'
  const root=document.documentElement
  const meta=document.querySelector('meta[name="theme-color"]')
  function apply(theme) {
    const light=theme==='light'
    root.dataset.theme=light?'light':'dark'
    meta.content=light?'#faf9f6':'#090909'
    const button=document.getElementById('theme')
    if (button) {
      button.title=light?'切换到深色模式':'切换到浅色模式'
      button.setAttribute('aria-label',button.title)
    }
  }
  let preferred='dark'
  try{preferred=localStorage.getItem(key)}catch{}
  apply(preferred)
  addEventListener('DOMContentLoaded',()=>{
    apply(root.dataset.theme)
    const button=document.getElementById('theme')
    button.onclick=()=>{
      const next=root.dataset.theme==='light'?'dark':'light'
      try{localStorage.setItem(key,next)}catch{}
      const swap=()=>apply(next)
      if (!document.startViewTransition||matchMedia('(prefers-reduced-motion: reduce)').matches)return swap()
      const rect=button.getBoundingClientRect()
      root.style.setProperty('--x',rect.left+rect.width/2+'px')
      root.style.setProperty('--y',rect.top+rect.height/2+'px')
      document.startViewTransition(swap)
    }
  },{once:true})
  addEventListener('storage',e=>{if(e.key===key)apply(e.newValue)})
})()
