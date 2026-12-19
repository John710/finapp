"use client";
/** Suite hooks delegate messages/ICU rendering to next-intl; URL layout is application configuration. */
import {useCallback} from "react";
import {useLocale,useTranslations} from "next-intl";
import {usePathname,useRouter} from "next/navigation";
import {rememberLocale} from "./remember-locale";
import {locales,defaultLocale,localePrefix} from "./catalogue-config";
import {supportedLocale,FALLBACK_LOCALE,type Locale} from "./core";
export type {Locale} from "./core";
export type Translator=(key:string,values?:Record<string,string|number>)=>string;
export function normalizeLocale(value:string|null|undefined):Locale {
 return supportedLocale(value,locales) ?? FALLBACK_LOCALE;
}
export function useI18n(){
 const locale=useLocale();
 const t=useTranslations();
 const router=useRouter();
 const pathname=usePathname();
 const setLocale=useCallback(async(next:string)=>{
  const chosen=normalizeLocale(next);
  await rememberLocale(chosen);
  const parts=pathname.split("/");
  if(supportedLocale(parts[1],locales))parts.splice(1,1);
  const bare=parts.join("/")||"/";
  const prefix=localePrefix === "never" || chosen === defaultLocale ? "" : `/${chosen}`;
  router.replace(`${prefix}${bare}${window.location.search}${window.location.hash}`,{scroll:false});
  router.refresh();
 },[pathname,router]);
 return {locale,t,setLocale};
}
export function useT():Translator{return useTranslations();}

