export function LanguageScript() {
  const script =
    "(function(){var l='en';try{var p=new URLSearchParams(location.search).get('lang');if(p==='bn'||p==='en'){l=p;try{localStorage.setItem('language',p);}catch(e){}}else{var s=localStorage.getItem('language');if(s==='bn'||s==='en'){l=s;}}}catch(e){}document.documentElement.setAttribute('data-language',l);document.documentElement.lang=l;})();";

  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
