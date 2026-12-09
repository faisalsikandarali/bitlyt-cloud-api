"use client";

import { useEffect, useState } from "react";
import { adminAPI } from "../../api/client";

export default function PaymentsPage() {
  const [loading, setLoading] = useState(true);
  const [payments, setPayments] = useState<any[]>([]);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const overview = await adminAPI.overview();
      setPayments(overview.payments || []);
    } catch (error) {
      console.error("Failed to load payments:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (id: number, approve: boolean) => {
    try {
      await adminAPI.verifyPayment(id, { approve, durationDays: 30 });
      loadData();
    } catch (error: any) {
      alert(error.message);
    }
  };

  if (loading) return <div className="text-center py-12">Loading...</div>;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Payment Verification</h1>

      <div className="bg-white rounded-lg shadow overflow-hidden">
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase">
                ID
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase">
                Owner
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase">
                Plan
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase">
                Amount
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase">
                Method
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase">
                Transaction Ref
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase">
                Status
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {payments.map((payment) => (
              <tr key={payment.id}>
                <td className="px-6 py-4 text-sm">#{payment.id}</td>
                <td className="px-6 py-4 text-sm">
                  <div>{payment.owner_name}</div>
                  <div className="text-xs text-slate-500">{payment.owner_email}</div>
                </td>
                <td className="px-6 py-4 text-sm">{payment.plan_name}</td>
                <td className="px-6 py-4 text-sm font-medium">
                  PKR {payment.amount.toLocaleString()}
                </td>
                <td className="px-6 py-4 text-sm capitalize">{payment.method}</td>
                <td className="px-6 py-4 text-sm font-mono">{payment.trx_ref}</td>
                <td className="px-6 py-4 text-sm">
                  <span
                    className={`px-2 py-1 rounded-full text-xs font-medium ${
                      payment.status === "verified"
                        ? "bg-green-100 text-green-800"
                        : payment.status === "rejected"
                        ? "bg-red-100 text-red-800"
                        : "bg-yellow-100 text-yellow-800"
                    }`}
                  >
                    {payment.status}
                  </span>
                </td>
                <td className="px-6 py-4 text-sm space-x-2">
                  {payment.status === "pending" && (
                    <>
                      <button
                        onClick={() => handleVerify(payment.id, true)}
                        className="text-green-600 hover:text-green-800 font-medium"
                      >
                        Approve
                      </button>
                      <button
                        onClick={() => handleVerify(payment.id, false)}
                        className="text-red-600 hover:text-red-800 font-medium"
                      >
                        Reject
                      </button>
                    </>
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
