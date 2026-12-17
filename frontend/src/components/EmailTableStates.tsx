"use client";

import { RefreshCw } from "lucide-react";
import type { ReactNode } from "react";

export function LoadingState({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-gray-400">
      <RefreshCw className="animate-spin mb-4" size={32} />
      <p>{label}</p>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-red-500">
      <p>{message}</p>
      <button
        onClick={onRetry}
        className="mt-4 text-blue-600 hover:text-blue-700 underline text-sm cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded px-1 transition-colors"
      >
        Try again
      </button>
    </div>
  );
}

export function EmptyState({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-gray-500">
      <div className="bg-gray-50 p-4 rounded-full mb-4">{icon}</div>
      <h3 className="text-lg font-medium text-gray-900">{title}</h3>
      <p className="text-sm mt-1">{text}</p>
    </div>
  );
}

export function TableToolbar({
  count,
  total,
  noun,
  isRefreshing,
  onRefresh,
}: {
  count: number;
  total: number;
  noun: string;
  isRefreshing: boolean;
  onRefresh: () => void;
}) {
  return (
    <div className="flex items-center justify-between mb-4">
      <p className="text-sm text-gray-500">
        {total > count ? `Showing ${count} of ${total} ${noun}s` : `${count} ${noun}${count === 1 ? "" : "s"}`}
        {" · auto-refreshes every 10s"}
      </p>
      <button
        onClick={onRefresh}
        className="inline-flex items-center gap-2 text-sm text-gray-600 hover:text-gray-900 px-3 py-1.5 rounded-lg hover:bg-gray-100 active:scale-95 transition-all cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <RefreshCw size={14} className={isRefreshing ? "animate-spin" : ""} />
        Refresh
      </button>
    </div>
  );
}
