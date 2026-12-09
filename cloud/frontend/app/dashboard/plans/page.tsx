"use client";

import { useEffect, useState } from "react";
import { adminAPI } from "../../api/client";

export default function PlansPage() {
  const [loading, setLoading] = useState(true);
  const [plans, setPlans] = useState<any[]>([]);
  const [editingPlan, setEditingPlan] = useState<any>(null);

  useEffect(() => {
    loadPlans();
  }, []);

  const loadPlans = async () => {
    try {
      const data = await adminAPI.plans();
      setPlans(data.plans || []);
    } catch (error) {
      console.error("Failed to load plans:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleUpdate = async (plan: any) => {
    try {
      await adminAPI.updatePlan(plan.id, {
        name: plan.name,
        price_monthly: plan.price_monthly,
        max_pcs: plan.max_pcs,
        max_employees: plan.max_employees,
        allow_cloud_sync: plan.allow_cloud_sync,
        allow_owner_dashboard: plan.allow_owner_dashboard,
        allow_anti_theft: plan.allow_anti_theft,
      });
      setEditingPlan(null);
      loadPlans();
    } catch (error: any) {
      alert(error.message);
    }
  };

  if (loading) return <div className="text-center py-12">Loading...</div>;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Pricing Plans</h1>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {plans.map((plan) => (
          <div key={plan.id} className="bg-white rounded-lg shadow p-6">
            {editingPlan?.id === plan.id ? (
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Plan Name
                  </label>
                  <input
                    type="text"
                    value={editingPlan.name}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, name: e.target.value })
                    }
                    className="w-full px-4 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Monthly Price (PKR)
                  </label>
                  <input
                    type="number"
                    value={editingPlan.price_monthly}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, price_monthly: Number(e.target.value) })
                    }
                    className="w-full px-4 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Max PCs
                  </label>
                  <input
                    type="number"
                    value={editingPlan.max_pcs}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, max_pcs: Number(e.target.value) })
                    }
                    className="w-full px-4 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Max Employees
                  </label>
                  <input
                    type="number"
                    value={editingPlan.max_employees}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, max_employees: Number(e.target.value) })
                    }
                    className="w-full px-4 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="space-y-2">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={editingPlan.allow_cloud_sync}
                      onChange={(e) =>
                        setEditingPlan({ ...editingPlan, allow_cloud_sync: e.target.checked })
                      }
                    />
                    <span className="text-sm">Cloud Sync</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={editingPlan.allow_owner_dashboard}
                      onChange={(e) =>
                        setEditingPlan({ ...editingPlan, allow_owner_dashboard: e.target.checked })
                      }
                    />
                    <span className="text-sm">Owner Dashboard</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={editingPlan.allow_anti_theft}
                      onChange={(e) =>
                        setEditingPlan({ ...editingPlan, allow_anti_theft: e.target.checked })
                      }
                    />
                    <span className="text-sm">Anti-Theft</span>
                  </label>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => handleUpdate(editingPlan)}
                    className="flex-1 bg-blue-600 text-white py-2 rounded-lg hover:bg-blue-700"
                  >
                    Save
                  </button>
                  <button
                    onClick={() => setEditingPlan(null)}
                    className="flex-1 bg-slate-200 text-slate-700 py-2 rounded-lg hover:bg-slate-300"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <>
                <h3 className="text-xl font-bold mb-2">{plan.name}</h3>
                <p className="text-3xl font-bold text-blue-600 mb-4">
                  PKR {plan.price_monthly.toLocaleString()}/month
                </p>
                <div className="space-y-2 text-sm text-slate-600 mb-6">
                  <p>• Max {plan.max_pcs} PC(s)</p>
                  <p>• Max {plan.max_employees} Employee(s)</p>
                  {plan.allow_cloud_sync && <p>• Cloud Sync</p>}
                  {plan.allow_owner_dashboard && <p>• Owner Dashboard</p>}
                  {plan.allow_anti_theft && <p>• Anti-Theft Protection</p>}
                </div>
                <button
                  onClick={() => setEditingPlan(plan)}
                  className="w-full bg-slate-200 text-slate-700 py-2 rounded-lg hover:bg-slate-300"
                >
                  Edit Plan
                </button>
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
