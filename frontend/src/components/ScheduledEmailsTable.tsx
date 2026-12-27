"use client";

import { format } from "date-fns";
import { Mail, Clock } from "lucide-react";
import { useEmailList } from "@/hooks/useEmailList";
import { EmptyState, ErrorState, LoadingState, TableToolbar } from "./EmailTableStates";

interface ScheduledEmail {
  id: string;
  campaignId: string;
  recipient: string;
  status: "PENDING" | "SCHEDULED" | "SENDING";
  displayStatus: "PENDING" | "SCHEDULED" | "SENDING" | "RATE LIMITED";
  scheduledAt: string;
  campaign: { subject: string };
}

const BADGE: Record<ScheduledEmail["displayStatus"], string> = {
  "RATE LIMITED": "bg-orange-100 text-orange-800",
  SCHEDULED: "bg-blue-100 text-blue-800",
  SENDING: "bg-purple-100 text-purple-800",
  PENDING: "bg-gray-100 text-gray-800",
};

<<<<<<< HEAD
  const fetchEmails = async () => {
    setIsLoading(true);
    setError("");
    try {
      const res = await axios.get(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/emails/scheduled`);
      setEmails(res.data);
    } catch (err) {
      setError("Failed to load scheduled emails.");
    } finally {
      setIsLoading(false);
    }
  };
=======
export default function ScheduledEmailsTable({ refreshKey }: { refreshKey: number }) {
  const { data: emails, total, error, isLoading, isRefreshing, refresh } = useEmailList<ScheduledEmail>(
    "/emails/scheduled",
    refreshKey
  );
>>>>>>> local-working-version

  if (isLoading) return <LoadingState label="Loading scheduled emails..." />;
  if (error && !emails) return <ErrorState message={error} onRetry={refresh} />;
  if (!emails || emails.length === 0) {
    return (
      <EmptyState
        icon={<Clock size={32} className="text-gray-400" />}
        title="No scheduled emails"
        text="When you compose a campaign, scheduled emails will appear here."
      />
    );
  }

  return (
    <div>
      <TableToolbar count={emails.length} total={total} noun="scheduled email" isRefreshing={isRefreshing} onRefresh={refresh} />
      {error && <p className="mb-3 text-sm text-red-600">{error} (showing last loaded data)</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left text-gray-500">
          <thead className="text-xs text-gray-700 uppercase bg-gray-50 border-b border-gray-200">
            <tr>
              <th scope="col" className="px-6 py-4 font-semibold">Recipient</th>
              <th scope="col" className="px-6 py-4 font-semibold">Subject</th>
              <th scope="col" className="px-6 py-4 font-semibold">Scheduled Time</th>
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
                  {format(new Date(email.scheduledAt), "MMM d, yyyy h:mm a")}
                </td>
                <td className="px-6 py-4">
                  <span
                    className={`px-2.5 py-1 text-xs font-medium rounded-full whitespace-nowrap ${BADGE[email.displayStatus] ?? BADGE.PENDING}`}
                    title={
                      email.displayStatus === "RATE LIMITED"
                        ? "The sender reached its hourly limit; this email will go out in the next hour."
                        : undefined
                    }
                  >
                    {email.displayStatus}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
