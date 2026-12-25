import { redirect, type RouterContextProvider } from "react-router";
import { getSession, commitSession, destroySession } from "./session.server";
import { getUserByEmail, isUserActive } from "./db.server";
import { getCloudflareContext } from "~/lib/router-context";

export type AuthUser = {
  meat_fact?: string | null;
  id: number;
  email: string;
  name: string | null;
  picture: string | null;
  is_admin: number;
  status: string;
  requires_reauth: number;
  session_version: number;
  notify_poll_updates: number;
  notify_event_updates: number;
  phone_number: string | null;
  sms_opt_in: number;
  sms_opt_out_at: string | null;
  sms_opt_out_source: "profile" | "sms" | null;
};

export type GoogleTokens = {
  access_token: string;
  token_type: string;
  scope: string;
  expires_in: number;
  refresh_token?: string;
  id_token?: string;
};

export type GoogleUserInfo = {
  id: string;
  email: string;
  verified_email?: boolean;
  hd?: string;
  name: string;
  given_name?: string;
  family_name?: string;
  picture?: string;
  locale?: string;
};

function getLocalDevAuthBypassEmail(context: Readonly<RouterContextProvider>) {
  if (!import.meta.env.DEV || process.env.NODE_ENV === "test") {
    return null;
  }

  return getCloudflareContext(context).env.DEV_AUTH_BYPASS_EMAIL?.trim() || null;
}

function isLocalhostRequest(request: Request) {
  return new URL(request.url).hostname === "localhost";
}

// Get current user from session
export async function getUser(
  request: Request,
  context: Readonly<RouterContextProvider>
): Promise<AuthUser | null> {
  const bypassEmail = getLocalDevAuthBypassEmail(context);

  if (bypassEmail && isLocalhostRequest(request)) {
    const user = await getUserByEmail(getCloudflareContext(context).env.DB, bypassEmail);
    if (user) {
      return user as AuthUser;
    }
  }

  const session = await getSession(request.headers.get("Cookie"));
  const userId = session.get("userId");
  const email = session.get("email");

  if (!userId || !email) {
    return null;
  }

  const db = getCloudflareContext(context).env.DB;
  const user = await getUserByEmail(db, email);

  // Email addresses can be reused after deletion; a session belongs to its
  // original account ID and must not authenticate a replacement account.
  if (!user || user.id !== userId) {
    return null;
  }

  // Cookies issued before versioning belong to generation zero. Revocation
  // remains effective after another browser completes a fresh OAuth login.
  if ((session.get("sessionVersion") ?? 0) !== user.session_version) {
    return null;
  }

  return user as AuthUser;
}

// Require authentication - redirect to login if not authenticated
export async function requireAuth(
  request: Request,
  context: Readonly<RouterContextProvider>
): Promise<AuthUser> {
  const user = await getUser(request, context);

  if (!user) {
    throw redirect("/login");
  }

  // Force re-authentication if required
  if (user.requires_reauth === 1) {
    throw await logout(request);
  }

  return user;
}

// Require active user - redirect if not active
export async function requireActiveUser(
  request: Request,
  context: Readonly<RouterContextProvider>
): Promise<AuthUser> {
  const user = await requireAuth(request, context);

  if (user.status !== "active") {
    throw redirect("/pending");
  }

  return user;
}

// Require admin user
export async function requireAdmin(
  request: Request,
  context: Readonly<RouterContextProvider>
): Promise<AuthUser> {
  const user = await requireActiveUser(request, context);

  if (!user.is_admin) {
    throw redirect("/dashboard");
  }

  return user;
}

// Create session for user
export async function createUserSession(
  userId: number,
  email: string,
  redirectTo: string,
  sessionVersion: number
) {
  const session = await getSession();
  session.set("userId", userId);
  session.set("email", email);
  session.set("sessionVersion", sessionVersion);

  return redirect(redirectTo, {
    headers: {
      "Set-Cookie": await commitSession(session),
    },
  });
}

// Destroy session
export async function logout(request: Request) {
  const session = await getSession(request.headers.get("Cookie"));

  return redirect("/", {
    headers: {
      "Set-Cookie": await destroySession(session),
    },
  });
}

// Google OAuth URLs
export function getGoogleAuthUrl(redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID || "",
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
  });

  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

// Exchange code for tokens
export async function getGoogleTokens(code: string, redirectUri: string): Promise<GoogleTokens> {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID || "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET || "",
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  if (!response.ok) {
    throw new Error("Failed to exchange code for tokens");
  }

  const payload = await response.json();
  return payload as GoogleTokens;
}

// Get user info from Google
export async function getGoogleUserInfo(accessToken: string): Promise<GoogleUserInfo> {
  const response = await fetch(
    "https://www.googleapis.com/oauth2/v2/userinfo",
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (!response.ok) {
    throw new Error("Failed to get user info");
  }

  const payload = await response.json();
  return payload as GoogleUserInfo;
}
