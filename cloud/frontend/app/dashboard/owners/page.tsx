"use client";

import { useEffect, useState } from "react";
import { adminAPI } from "../../api/client";

export default function OwnersPage() {
  const [loading, setLoading] = useState(true);
  const [licenses, setLicenses] = useState<any[]>([]);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const overview = await adminAPI.overview();
      setLicenses(overview.licenses || []);
    } catch (error) {
      console.error("Failed to load data:", error);
    } finally {
      setLoading(false);
    }
  };

  if (loading) return <div className="text-center py-12">Loading...</div>;

  // Group by owner
  const ownersMap = new Map();
  licenses.forEach((lic) => {
    if (!ownersMap.has(lic.owner_id)) {
      ownersMap.set(lic.owner_id, {
        id: lic.owner_id,
        name: lic.owner_name,
        email: lic.owner_email,
        licenses: [],
      });
    }
    ownersMap.get(lic.owner_id).licenses.push(lic);
  });

  const owners = Array.from(ownersMap.values());

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Shop Owners</h1>

      <div className="bg-white rounded-lg shadow overflow-hidden">
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase">
                Owner
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase">
                Email
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase">
                Total Licenses
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase">
                Active Licenses
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase">
                Total PCs
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {owners.map((owner: any) => {
              const activeLicenses = owner.licenses.filter((l: any) => l.status === "active").length;
              const totalPCs = owner.licenses.reduce((sum: number, l: any) => sum + l.max_pcs, 0);

              return (
                <tr key={owner.id}>
                  <td className="px-6 py-4 text-sm font-medium">{owner.name}</td>
                  <td className="px-6 py-4 text-sm">{owner.email}</td>
                  <td className="px-6 py-4 text-sm">{owner.licenses.length}</td>
                  <td className="px-6 py-4 text-sm text-green-600">{activeLicenses}</td>
                  <td className="px-6 py-4 text-sm">{totalPCs}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
