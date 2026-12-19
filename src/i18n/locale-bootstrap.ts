/** Fixed pre-hydration locale bootstrap: migrate legacy storage once, then keep cookie/API and SSR in agreement. */
export function localeBootstrapScript(config: {
  cookieName: string;
  locales: readonly string[];
  serverLocale: string;
  legacyKey?: string | null;
  allowLegacy?: boolean;
}): string {
  const json = JSON.stringify(config).replace(/</g, "\\u003c");
  return `(()=>{try{const c=${json};const read=()=>document.cookie.split(";").map(x=>x.trim()).find(x=>x.startsWith(c.cookieName+"="))?.slice(c.cookieName.length+1);let locale=c.serverLocale;const cookie=read();if(c.allowLegacy&&c.legacyKey&&!c.locales.includes(cookie)){const old=localStorage.getItem(c.legacyKey);if(c.locales.includes(old))locale=old;}if(cookie!==locale)document.cookie=c.cookieName+"="+encodeURIComponent(locale)+";path=/;max-age=31536000;samesite=lax";if(c.legacyKey){try{localStorage.setItem(c.legacyKey,locale);}catch{}}if(locale!==c.serverLocale&&read()===locale){document.documentElement.style.visibility="hidden";location.replace(location.href);}}catch{document.documentElement.style.visibility="";}})();`;
}
