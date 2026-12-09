"use client";

import Link from "next/link";
import React from "react";
import { BarChart3, FileText, LogOut } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";

export function BrandMark({
  href = "/",
  size = "md",
}: {
  href?: string;
  size?: "sm" | "md";
}) {
  const boxClass =
    size === "sm"
      ? "w-7 h-7 rounded-lg text-base"
      : "w-8 h-8 rounded-lg text-lg";
  const textClass = size === "sm" ? "text-lg" : "text-xl";

  return (
    <Link
      href={href}
      className="inline-flex items-center gap-2.5 text-slate-900 font-bold tracking-tight hover:opacity-90 transition-opacity"
    >
      <span
        className={`${boxClass} bg-indigo-600 text-white flex items-center justify-center font-black shadow-xs`}
      >
        T
      </span>
      <span className={textClass}>Telaah</span>
    </Link>
  );
}

export interface AppHeaderProps {
  activePage?: "home" | "papers" | "eval";
  subtitle?: string;
  maxWidthClass?: string;
}

export function AppHeader({
  activePage,
  subtitle,
  maxWidthClass = "max-w-6xl",
}: AppHeaderProps) {
  const { user, isLoading, logout } = useAuth();

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md">
      <div
        className={`${maxWidthClass} mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <BrandMark />
          {subtitle && (
            <>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 truncate">
                {subtitle}
              </span>
            </>
          )}
        </div>

        <nav className="flex items-center gap-2 sm:gap-3">
          {!isLoading && user && (
            <Link
              href="/papers"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors ${
                activePage === "papers"
                  ? "bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
              }`}
            >
              <FileText className="w-4 h-4" />
              <span className="hidden sm:inline">Dashboard Paper</span>
              <span className="sm:hidden">Paper</span>
            </Link>
          )}

          <Link
            href="/eval"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors ${
              activePage === "eval"
                ? "bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            <span className="hidden sm:inline">Hasil Evaluasi</span>
            <span className="sm:hidden">Evaluasi</span>
          </Link>

          {!isLoading && (
            <>
              {user ? (
                <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
                  <span
                    className="hidden md:inline-block text-xs font-medium text-slate-600 bg-slate-100 px-2.5 py-1 rounded-full border border-slate-200 max-w-[180px] truncate"
                    title={user.email}
                  >
                    {user.email}
                  </span>
                  <button
                    type="button"
                    onClick={logout}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                    title="Keluar dari akun"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Keluar</span>
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
                  <Link
                    href="/login"
                    className="px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                  >
                    Masuk
                  </Link>
                  <Link
                    href="/register"
                    className="px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold bg-indigo-600 text-white hover:bg-indigo-700 shadow-xs transition-colors"
                  >
                    Daftar Gratis
                  </Link>
                </div>
              )}
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
