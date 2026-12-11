import 'server-only';
import { cookies } from 'next/headers';
import { dictionaries, LOCALES, type Locale } from './dictionaries';

export async function getLocale(): Promise<Locale> {
  const c = (await cookies()).get('lang')?.value as Locale | undefined;
  if (c && LOCALES.includes(c)) return c;
  const d = process.env.DEFAULT_LOCALE as Locale | undefined;
  return d && LOCALES.includes(d) ? d : 'tr';
}

export async function getDict() {
  const locale = await getLocale();
  return { locale, t: dictionaries[locale] };
}
