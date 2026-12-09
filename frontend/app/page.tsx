"use client";

import { useEffect, useState } from "react";

export default function Home() {
  const [health, setHealth] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/cloud/health")
      .then((res) => res.json())
      .then((data) => {
        setHealth(data);
        setLoading(false);
      })
      .catch((err) => {
        console.error("Health check failed:", err);
        setLoading(false);
      });
  }, []);

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-gray-900">BitLyt Print Cloud</h1>
          <p className="mt-2 text-gray-600">Admin & Owner Control Center</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">System Status</h2>
            {loading ? (
              <p className="text-gray-500">Loading...</p>
            ) : health ? (
              <div className="space-y-2">
                <p className="text-sm text-gray-600">
                  <span className="font-medium">Status:</span>{" "}
                  <span className={health.status === "ok" ? "text-green-600" : "text-red-600"}>
                    {health.status}
                  </span>
                </p>
                <p className="text-sm text-gray-600">
                  <span className="font-medium">Service:</span> {health.service}
                </p>
                <p className="text-sm text-gray-600">
                  <span className="font-medium">Database:</span>{" "}
                  <span className={health.db === "ok" ? "text-green-600" : "text-red-600"}>
                    {health.db}
                  </span>
                </p>
                <p className="text-sm text-gray-600">
                  <span className="font-medium">Timestamp:</span>{" "}
                  {new Date(health.timestamp).toLocaleString()}
                </p>
              </div>
            ) : (
              <p className="text-red-500">Failed to connect to API</p>
            )}
          </div>

          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Quick Actions</h2>
            <div className="space-y-3">
              <button className="w-full bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 transition">
                View Admin Panel
              </button>
              <button className="w-full bg-gray-200 text-gray-800 px-4 py-2 rounded hover:bg-gray-300 transition">
                Manage Licenses
              </button>
              <button className="w-full bg-gray-200 text-gray-800 px-4 py-2 rounded hover:bg-gray-300 transition">
                Sync Settings
              </button>
            </div>
          </div>

          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Recent Activity</h2>
            <p className="text-sm text-gray-500">No recent activity</p>
          </div>
        </div>
      </div>
    </div>
  );
}
