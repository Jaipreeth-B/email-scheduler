"use client";

import { useEffect, useRef, useState } from "react";
import Papa from "papaparse";
import toast from "react-hot-toast";
import { X, Upload, Send } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";

interface ComposeEmailModalProps {
  onClose: () => void;
  onCreated: () => void;
}

interface CreateCampaignResponse {
  campaignId: string;
  totalScheduled: number;
  duplicatesRemoved: number;
  senderEmail: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** `yyyy-MM-ddTHH:mm` in the browser's local time, as datetime-local expects. */
function toLocalInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Get the email addresses out of parsed CSV rows. Uses a column named "email"
 * if the first row is a header, otherwise the first column.
 */
function extractLeads(rows: string[][]): { leads: string[]; invalid: number } {
  if (rows.length === 0) return { leads: [], invalid: 0 };
  const header = rows[0].map((c) => String(c ?? "").trim().toLowerCase());
  const emailCol = header.findIndex((c) => c === "email" || c === "e-mail" || c === "email address");
  const hasHeader = emailCol !== -1 || !EMAIL_RE.test(header[0] ?? "");
  const col = emailCol === -1 ? 0 : emailCol;

  const seen = new Set<string>();
  let invalid = 0;
  for (const row of hasHeader ? rows.slice(1) : rows) {
    const value = String(row[col] ?? "").trim().toLowerCase();
    if (!value) continue;
    if (EMAIL_RE.test(value)) seen.add(value);
    else invalid++;
  }
  return { leads: [...seen], invalid };
}

export default function ComposeEmailModal({ onClose, onCreated }: ComposeEmailModalProps) {
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [leads, setLeads] = useState<string[]>([]);
  const [fileInfo, setFileInfo] = useState("");
  const [scheduledAt, setScheduledAt] = useState(() => toLocalInputValue(new Date(Date.now() + 60_000)));
  const [hourlyLimit, setHourlyLimit] = useState(100);
  const [delayMinutes, setDelayMinutes] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  // Close on Escape.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isLoading) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, isLoading]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-selecting the same file later
    if (!file) return;

    Papa.parse<string[]>(file, {
      skipEmptyLines: true,
      complete: (results) => {
        const { leads: parsed, invalid } = extractLeads(results.data);
        setLeads(parsed);
        if (parsed.length === 0) {
          setFileInfo("");
          setError(`No valid email addresses found in ${file.name}.`);
        } else {
          setError("");
          setFileInfo(`${file.name}${invalid ? ` · ${invalid} invalid row(s) skipped` : ""}`);
        }
      },
      error: () => setError("Failed to parse CSV file."),
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (leads.length === 0) {
      setError("Please upload a CSV with at least one lead (recipient).");
      return;
    }
    const when = new Date(scheduledAt);
    if (Number.isNaN(when.getTime())) {
      setError("Please choose a valid schedule time.");
      return;
    }

    setIsLoading(true);
    setError("");
    try {
      const { data } = await api.post<CreateCampaignResponse>("/campaigns", {
        subject,
        body,
        leads,
        // datetime-local is in the browser's timezone; convert to an absolute UTC instant.
        scheduledAt: when.toISOString(),
        hourlyLimit,
        delayMinutes,
<<<<<<< HEAD
        userId: (session?.user as any)?.id || "anonymous",
      };

      await axios.post(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/campaigns`, payload);

      // Reset and close
      setSubject("");
      setBody("");
      setLeads([]);
      setScheduledAt("");
      setHourlyLimit(100);
      setDelayMinutes(0);
=======
      });
      toast.success(
        `${data.totalScheduled} email${data.totalScheduled === 1 ? "" : "s"} scheduled` +
          (data.duplicatesRemoved ? ` (${data.duplicatesRemoved} duplicates removed)` : "")
      );
      onCreated();
>>>>>>> local-working-version
      onClose();
    } catch (err) {
      const message = apiErrorMessage(err, "Failed to create campaign.");
      setError(message);
      toast.error(message);
    } finally {
      setIsLoading(false);
    }
  };

  const inputClass =
    "w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-4 focus:ring-blue-100 focus:border-blue-500 hover:border-gray-400 transition-all duration-150 outline-none text-gray-900 placeholder:text-gray-500 shadow-sm";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/50 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="compose-title"
    >
      <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between">
          <h2 id="compose-title" className="text-xl font-bold text-gray-900">Compose Campaign</h2>
          <button
            onClick={onClose}
            disabled={isLoading}
            aria-label="Close"
            className="p-2 text-gray-400 hover:text-gray-600 rounded-full hover:bg-gray-100 active:bg-gray-200 active:scale-95 transition-all duration-150 cursor-pointer focus-visible:ring-2 focus-visible:ring-blue-500 outline-none"
          >
            <X size={20} />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1">
          {error && <div className="mb-6 p-4 bg-red-50 text-red-700 rounded-lg text-sm">{error}</div>}

          <form id="compose-form" onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label htmlFor="subject" className="block text-sm font-medium text-gray-700 mb-2">Subject</label>
              <input
                id="subject"
                type="text"
                required
                maxLength={998}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className={inputClass}
                placeholder="Exciting news!"
              />
            </div>

            <div>
              <label htmlFor="body" className="block text-sm font-medium text-gray-700 mb-2">Email Body</label>
              <textarea
                id="body"
                required
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={5}
                className={`${inputClass} resize-y`}
                placeholder="Write your email here..."
              />
            </div>

            <div>
              <span className="block text-sm font-medium text-gray-700 mb-2">
                Leads (CSV Upload)
                <span className="ml-2 text-gray-400 font-normal">
                  An &quot;email&quot; column, or emails in the first column
                </span>
              </span>
              <div className="flex flex-wrap items-center gap-4">
                <input type="file" accept=".csv,.txt" className="hidden" ref={fileInputRef} onChange={handleFileUpload} />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-2 px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-500 hover:bg-gray-50 hover:text-gray-700 active:bg-gray-100 active:scale-95 transition-all duration-150 cursor-pointer focus-visible:ring-4 focus-visible:ring-blue-100 outline-none shadow-sm"
                >
                  <Upload size={16} />
                  Upload CSV
                </button>
                <span className="text-sm text-gray-500">
                  {leads.length > 0
                    ? `${leads.length} unique lead${leads.length === 1 ? "" : "s"} loaded${fileInfo ? ` (${fileInfo})` : ""}`
                    : "No leads selected"}
                </span>
                {leads.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setLeads([]);
                      setFileInfo("");
                    }}
                    className="text-sm text-gray-500 underline hover:text-gray-700 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div>
                <label htmlFor="scheduledAt" className="block text-sm font-medium text-gray-700 mb-2">
                  Schedule Time
                </label>
                <input
                  id="scheduledAt"
                  type="datetime-local"
                  required
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  className="w-full h-12 px-4 border border-gray-300 rounded-xl bg-white text-gray-900 text-sm shadow-sm outline-none transition-all hover:border-gray-400 focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
                />
                <p className="mt-1.5 text-xs text-gray-500">
                  Your local time ({timeZone}). A time in the past sends right away.
                </p>
              </div>

              <div>
                <label htmlFor="hourlyLimit" className="block text-sm font-medium text-gray-700 mb-2">Hourly Limit</label>
                <input
                  id="hourlyLimit"
                  type="number"
                  min={1}
                  step={1}
                  required
                  value={hourlyLimit}
                  onChange={(e) => setHourlyLimit(Number(e.target.value))}
                  className={inputClass}
                  placeholder="100"
                />
                <p className="mt-1.5 text-xs text-gray-500">Max emails per hour from your address.</p>
              </div>

              <div>
                <label htmlFor="delayMinutes" className="block text-sm font-medium text-gray-700 mb-2">
                  Delay between emails (minutes)
                </label>
                <input
                  id="delayMinutes"
                  type="number"
                  min={0}
                  step="any"
                  required
                  value={delayMinutes}
                  onChange={(e) => setDelayMinutes(Number(e.target.value))}
                  className={inputClass}
                  placeholder="0"
                />
              </div>
            </div>
          </form>
        </div>

        <div className="px-6 py-4 border-t border-gray-200 bg-gray-50 flex items-center justify-end gap-3 rounded-b-xl">
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="disabled:opacity-50 disabled:cursor-not-allowed px-5 py-2.5 text-sm font-medium text-gray-700 hover:text-gray-900 hover:bg-gray-100 active:bg-gray-200 active:scale-95 transition-all duration-150 cursor-pointer rounded-lg focus-visible:ring-2 focus-visible:ring-gray-300 outline-none"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="compose-form"
            disabled={isLoading}
            className="flex items-center gap-2 bg-blue-600 text-white px-5 py-2.5 rounded-lg hover:bg-blue-700 active:bg-blue-800 active:scale-95 transition-all duration-150 cursor-pointer focus-visible:ring-4 focus-visible:ring-blue-200 outline-none font-medium shadow-sm disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 disabled:hover:bg-blue-600"
          >
            {isLoading ? (
              <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <Send size={18} />
            )}
            Schedule Campaign
          </button>
        </div>
      </div>
    </div>
  );
}
