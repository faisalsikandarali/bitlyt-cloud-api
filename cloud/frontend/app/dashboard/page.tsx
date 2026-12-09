"use client";

import { useEffect, useState } from "react";
import { adminAPI } from "../api/client";

export default function DashboardOverview() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    loadOverview();
  }, []);

  const loadOverview = async () => {
    try {
      const response = await adminAPI.overview();
      setData(response);
    } catch (error) {
      console.error("Failed to load overview:", error);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return <div className="text-center py-12">Loading...</div>;
  }

  if (!data) {
    return <div className="text-center py-12 text-red-600">Failed to load data</div>;
  }

  const stats = data.stats || {};

  return (
    <div className="space-y-6">
      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white rounded-lg shadow p-6">
          <p className="text-sm text-slate-600">Total Owners</p>
          <p className="text-3xl font-bold text-slate-900 mt-2">{stats.total_owners || 0}</p>
        </div>
        <div className="bg-white rounded-lg shadow p-6">
          <p className="text-sm text-slate-600">Active Licenses</p>
          <p className="text-3xl font-bold text-green-600 mt-2">{stats.active_licenses || 0}</p>
        </div>
        <div className="bg-white rounded-lg shadow p-6">
          <p className="text-sm text-slate-600">Active Devices</p>
          <p className="text-3xl font-bold text-blue-600 mt-2">{stats.active_devices || 0}</p>
        </div>
        <div className="bg-white rounded-lg shadow p-6">
          <p className="text-sm text-slate-600">Total Revenue</p>
          <p className="text-3xl font-bold text-purple-600 mt-2">
            PKR {stats.total_revenue ? stats.total_revenue.toLocaleString() : 0}
          </p>
        </div>
        <div className="bg-white rounded-lg shadow p-6">
          <p className="text-sm text-slate-600">Pending Payments</p>
          <p className="text-3xl font-bold text-amber-600 mt-2">{stats.pending_payments || 0}</p>
        </div>
      </div>

      {/* Recent Licenses */}
      <div className="bg-white rounded-lg shadow">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="text-lg font-semibold">Recent Licenses</h3>
        </div>
        <div className="overflow-x-auto">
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
                  PCs Used
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {data.licenses?.slice(0, 10).map((lic: any) => (
                <tr key={lic.id}>
                  <td className="px-6 py-4 text-sm font-mono">{lic.license_key}</td>
                  <td className="px-6 py-4 text-sm">{lic.owner_name}</td>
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
                  <td className="px-6 py-4 text-sm">{lic.used_pcs || 0}/{lic.max_pcs}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Payments */}
      <div className="bg-white rounded-lg shadow">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="text-lg font-semibold">Recent Payments</h3>
        </div>
        <div className="overflow-x-auto">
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
                  Status
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {data.payments?.slice(0, 10).map((payment: any) => (
                <tr key={payment.id}>
                  <td className="px-6 py-4 text-sm">#{payment.id}</td>
                  <td className="px-6 py-4 text-sm">{payment.owner_name}</td>
                  <td className="px-6 py-4 text-sm">{payment.plan_name}</td>
                  <td className="px-6 py-4 text-sm font-medium">
                    PKR {payment.amount.toLocaleString()}
                  </td>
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
