// Loaded before the stylesheet to restore the saved palette before first paint.
;(() => {
  const key='jinheng.theme'
  const root=document.documentElement
  const meta=document.querySelector('meta[name="theme-color"]')
  function apply(theme) {
    const light=theme==='light'
    root.dataset.theme=light?'light':'dark'
    meta.content=light?'#ffffff':'#0d1014'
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
    document.getElementById('theme').onclick=()=>{
      apply(root.dataset.theme==='light'?'dark':'light')
      try{localStorage.setItem(key,root.dataset.theme)}catch{}
    }
  },{once:true})
  addEventListener('storage',e=>{if(e.key===key)apply(e.newValue)})
})()
