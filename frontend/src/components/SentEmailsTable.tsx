"use client";

import { format } from "date-fns";
import { Mail, CheckCircle } from "lucide-react";
import { useEmailList } from "@/hooks/useEmailList";
import { EmptyState, ErrorState, LoadingState, TableToolbar } from "./EmailTableStates";

interface SentEmail {
  id: string;
  campaignId: string;
  recipient: string;
  status: "SENT" | "FAILED";
  sentAt: string | null;
  updatedAt: string;
  failedReason: string | null;
  campaign: { subject: string };
}

export default function SentEmailsTable({ refreshKey }: { refreshKey: number }) {
  const { data: emails, total, error, isLoading, isRefreshing, refresh } = useEmailList<SentEmail>(
    "/emails/sent",
    refreshKey
  );

<<<<<<< HEAD
  const fetchEmails = async () => {
    setIsLoading(true);
    setError("");
    try {
      const res = await axios.get(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/emails/sent`);
      setEmails(res.data);
    } catch (err) {
      setError("Failed to load sent emails.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchEmails();
  }, []);

  if (isLoading) {
=======
  if (isLoading) return <LoadingState label="Loading sent emails..." />;
  if (error && !emails) return <ErrorState message={error} onRetry={refresh} />;
  if (!emails || emails.length === 0) {
>>>>>>> local-working-version
    return (
      <EmptyState
        icon={<CheckCircle size={32} className="text-gray-400" />}
        title="No emails sent yet"
        text="Emails will appear here once they have been processed."
      />
    );
  }

  return (
    <div>
      <TableToolbar count={emails.length} total={total} noun="processed email" isRefreshing={isRefreshing} onRefresh={refresh} />
      {error && <p className="mb-3 text-sm text-red-600">{error} (showing last loaded data)</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left text-gray-500">
          <thead className="text-xs text-gray-700 uppercase bg-gray-50 border-b border-gray-200">
            <tr>
              <th scope="col" className="px-6 py-4 font-semibold">Recipient</th>
              <th scope="col" className="px-6 py-4 font-semibold">Subject</th>
              <th scope="col" className="px-6 py-4 font-semibold">Sent / Failed At</th>
              <th scope="col" className="px-6 py-4 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody>
            {emails.map((email) => (
              <tr key={email.id} className="bg-white border-b border-gray-100 hover:bg-gray-50 transition-colors">
                <td className="px-6 py-4 font-medium text-gray-900">
                  <div className="flex items-center gap-3">
                    <Mail size={16} className="text-gray-400 shrink-0" />
                    {email.recipient}
                  </div>
                </td>
                <td className="px-6 py-4 text-gray-600">{email.campaign.subject}</td>
                <td className="px-6 py-4 text-gray-600 whitespace-nowrap">
                  {format(new Date(email.sentAt ?? email.updatedAt), "MMM d, yyyy h:mm a")}
                </td>
                <td className="px-6 py-4">
                  <span
                    className={`px-2.5 py-1 text-xs font-medium rounded-full ${
                      email.status === "SENT" ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"
                    }`}
                    title={email.failedReason ?? undefined}
                  >
                    {email.status}
                  </span>
                  {email.status === "FAILED" && email.failedReason && (
                    <p className="mt-1 text-xs text-red-600 max-w-xs truncate" title={email.failedReason}>
                      {email.failedReason}
                    </p>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
