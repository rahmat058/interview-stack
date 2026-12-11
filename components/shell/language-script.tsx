export function LanguageScript() {
  const script =
    "(function(){try{var l=localStorage.getItem('language');if(l!=='bn'&&l!=='en'){l='en';}document.documentElement.setAttribute('data-language',l);document.documentElement.lang=l;}catch(e){document.documentElement.setAttribute('data-language','en');}})();";

  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
