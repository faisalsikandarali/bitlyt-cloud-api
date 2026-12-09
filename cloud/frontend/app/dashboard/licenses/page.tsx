"use client";

import { useEffect, useState } from "react";
import { adminAPI } from "../../api/client";

export default function LicensesPage() {
  const [loading, setLoading] = useState(true);
  const [licenses, setLicenses] = useState<any[]>([]);
  const [plans, setPlans] = useState<any[]>([]);
  const [showIssueModal, setShowIssueModal] = useState(false);
  const [formData, setFormData] = useState({
    ownerId: "",
    planId: "",
    durationDays: "30",
    notes: "",
  });

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const overview = await adminAPI.overview();
      setLicenses(overview.licenses || []);
      const plansData = await adminAPI.plans();
      setPlans(plansData.plans || []);
    } catch (error) {
      console.error("Failed to load data:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleIssueLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminAPI.issueLicense({
        ownerId: Number(formData.ownerId),
        planId: Number(formData.planId),
        durationDays: Number(formData.durationDays),
        notes: formData.notes,
      });
      setShowIssueModal(false);
      loadData();
    } catch (error: any) {
      alert(error.message);
    }
  };

  const handleUpdateStatus = async (id: number, status: string) => {
    try {
      await adminAPI.updateLicenseStatus(id, status);
      loadData();
    } catch (error: any) {
      alert(error.message);
    }
  };

  const handleRenew = async (id: number) => {
    try {
      await adminAPI.renewLicense(id, 30);
      loadData();
    } catch (error: any) {
      alert(error.message);
    }
  };

  if (loading) return <div className="text-center py-12">Loading...</div>;

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold">License Management</h1>
        <button
          onClick={() => setShowIssueModal(true)}
          className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition"
        >
          Issue New License
        </button>
      </div>

      <div className="bg-white rounded-lg shadow overflow-hidden">
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase">
                License Key
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase">
                Owner
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase">
                Plan
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase">
                Status
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase">
                Expires
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase">
                PCs
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {licenses.map((lic) => (
              <tr key={lic.id}>
                <td className="px-6 py-4 text-sm font-mono">{lic.license_key}</td>
                <td className="px-6 py-4 text-sm">
                  <div>{lic.owner_name}</div>
                  <div className="text-xs text-slate-500">{lic.owner_email}</div>
                </td>
                <td className="px-6 py-4 text-sm">{lic.plan_name}</td>
                <td className="px-6 py-4 text-sm">
                  <span
                    className={`px-2 py-1 rounded-full text-xs font-medium ${
                      lic.status === "active"
                        ? "bg-green-100 text-green-800"
                        : lic.status === "suspended"
                        ? "bg-red-100 text-red-800"
                        : "bg-yellow-100 text-yellow-800"
                    }`}
                  >
                    {lic.status}
                  </span>
                </td>
                <td className="px-6 py-4 text-sm">
                  {lic.expires_at ? new Date(lic.expires_at).toLocaleDateString() : "N/A"}
                </td>
                <td className="px-6 py-4 text-sm">
                  {lic.used_pcs || 0}/{lic.max_pcs}
                </td>
                <td className="px-6 py-4 text-sm space-x-2">
                  {lic.status === "active" && (
                    <button
                      onClick={() => handleUpdateStatus(lic.id, "suspended")}
                      className="text-red-600 hover:text-red-800"
                    >
                      Suspend
                    </button>
                  )}
                  {lic.status === "suspended" && (
                    <button
                      onClick={() => handleUpdateStatus(lic.id, "active")}
                      className="text-green-600 hover:text-green-800"
                    >
                      Activate
                    </button>
                  )}
                  <button
                    onClick={() => handleRenew(lic.id)}
                    className="text-blue-600 hover:text-blue-800"
                  >
                    Renew
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Issue License Modal */}
      {showIssueModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 w-full max-w-md">
            <h2 className="text-xl font-bold mb-4">Issue New License</h2>
            <form onSubmit={handleIssueLicense} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Owner ID
                </label>
                <input
                  type="number"
                  required
                  value={formData.ownerId}
                  onChange={(e) => setFormData({ ...formData, ownerId: e.target.value })}
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Plan
                </label>
                <select
                  required
                  value={formData.planId}
                  onChange={(e) => setFormData({ ...formData, planId: e.target.value })}
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg"
                >
                  <option value="">Select Plan</option>
                  {plans.map((plan) => (
                    <option key={plan.id} value={plan.id}>
                      {plan.name} - PKR {plan.price_monthly}/month
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Duration (Days)
                </label>
                <input
                  type="number"
                  required
                  value={formData.durationDays}
                  onChange={(e) => setFormData({ ...formData, durationDays: e.target.value })}
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Notes
                </label>
                <textarea
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  className="w-full px-4 py-2 border border-slate-300 rounded-lg"
                  rows={3}
                />
              </div>
              <div className="flex gap-4">
                <button
                  type="submit"
                  className="flex-1 bg-blue-600 text-white py-2 rounded-lg hover:bg-blue-700"
                >
                  Issue License
                </button>
                <button
                  type="button"
                  onClick={() => setShowIssueModal(false)}
                  className="flex-1 bg-slate-200 text-slate-700 py-2 rounded-lg hover:bg-slate-300"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
