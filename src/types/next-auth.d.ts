import "next-auth";
import "next-auth/jwt";
import type { AuthIdentity } from "@/features/auth/types";

declare module "next-auth" {
  interface Session {
    user?: AuthIdentity;
    /** No se pudo comprobar la sesión por un error transitorio; no equivale a vencimiento. */
    unavailable?: boolean;
  }
  interface User {
    userVersion: number;
    mustChangePassword: boolean;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    secondFactor?: "VERIFIED" | "PENDING" | "RECOVERY";
    userVersion?: number;
    mustChangePassword?: boolean;
    sid?: string;
    idleExpiresAt?: number;
    sessionUnavailable?: boolean;
  }
}
