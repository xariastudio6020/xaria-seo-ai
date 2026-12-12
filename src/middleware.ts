import { NextResponse, type NextRequest } from 'next/server';
import { getSessionCookie } from 'better-auth/cookies';

const PUBLIC = ['/login', '/register', '/api/auth', '/api/health', '/api/stripe/webhook'];

/** Hızlı ön kontrol: oturum çerezi yoksa giriş sayfasına gönder.
 *  Asıl doğrulama her sayfada sunucu tarafında requireUser() ile yapılır. */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(p + '/'))) return NextResponse.next();
  if (!getSessionCookie(req)) {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.search = '';
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // api/fixer büyük dosya yüklemesi alır ve oturumu kendisi kontrol eder (middleware gövde sınırına takılmasın)
  matcher: ['/((?!_next/static|_next/image|favicon.ico|robots.txt|api/fixer).*)'],
};
