"use client";

import { useEffect, useState } from "react";
import { adminAPI } from "../../api/client";

export default function SupportPage() {
  const [loading, setLoading] = useState(true);
  const [tickets, setTickets] = useState<any[]>([]);
  const [replyingTo, setReplyingTo] = useState<number | null>(null);
  const [replyText, setReplyText] = useState("");

  useEffect(() => {
    loadTickets();
  }, []);

  const loadTickets = async () => {
    try {
      const data = await adminAPI.supportTickets();
      setTickets(data.tickets || []);
    } catch (error) {
      console.error("Failed to load tickets:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleReply = async (ticketId: number) => {
    try {
      await adminAPI.replySupport(ticketId, replyText, false);
      setReplyingTo(null);
      setReplyText("");
      loadTickets();
    } catch (error: any) {
      alert(error.message);
    }
  };

  const handleClose = async (ticketId: number) => {
    try {
      await adminAPI.replySupport(ticketId, "Ticket closed by admin", true);
      loadTickets();
    } catch (error: any) {
      alert(error.message);
    }
  };

  if (loading) return <div className="text-center py-12">Loading...</div>;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Support Tickets</h1>

      <div className="space-y-4">
        {tickets.map((ticket) => (
          <div key={ticket.id} className="bg-white rounded-lg shadow p-6">
            <div className="flex justify-between items-start mb-4">
              <div>
                <h3 className="font-semibold text-lg">{ticket.subject}</h3>
                <p className="text-sm text-slate-600">
                  {ticket.owner_name} ({ticket.owner_email}) - {ticket.owner_phone}
                </p>
                <p className="text-xs text-slate-500">
                  {new Date(ticket.created_at).toLocaleString()}
                </p>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-xs font-medium ${
                  ticket.status === "open"
                    ? "bg-yellow-100 text-yellow-800"
                    : ticket.status === "replied"
                    ? "bg-blue-100 text-blue-800"
                    : "bg-green-100 text-green-800"
                }`}
              >
                {ticket.status}
              </span>
            </div>

            <div className="bg-slate-50 p-4 rounded-lg mb-4">
              <p className="text-sm">{ticket.message}</p>
            </div>

            {ticket.admin_reply && (
              <div className="bg-blue-50 p-4 rounded-lg mb-4">
                <p className="text-sm font-medium mb-1">Admin Reply:</p>
                <p className="text-sm">{ticket.admin_reply}</p>
              </div>
            )}

            {replyingTo === ticket.id ? (
              <div className="space-y-2">
                <textarea
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Type your reply..."
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg"
                  rows={3}
                />
                <div className="flex gap-2">
                  <button
                    onClick={() => handleReply(ticket.id)}
                    className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700"
                  >
                    Send Reply
                  </button>
                  <button
                    onClick={() => setReplyingTo(null)}
                    className="bg-slate-200 text-slate-700 px-4 py-2 rounded-lg hover:bg-slate-300"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex gap-2">
                <button
                  onClick={() => setReplyingTo(ticket.id)}
                  className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700"
                >
                  Reply
                </button>
                {ticket.status !== "closed" && (
                  <button
                    onClick={() => handleClose(ticket.id)}
                    className="bg-slate-200 text-slate-700 px-4 py-2 rounded-lg hover:bg-slate-300"
                  >
                    Close
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
