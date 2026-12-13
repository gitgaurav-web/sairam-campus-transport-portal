import React, { useEffect, useState } from 'react';
import { apiRequest } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { Driver } from '../../types';
import {
  ShieldCheck,
  Plus,
  Edit2,
  Trash2,
  Phone,
  IdCard,
  AlertTriangle,
  CheckCircle2,
  X,
  Calendar,
  Search,
} from 'lucide-react';

export const AdminDriversPage: React.FC = () => {
  const { isAdmin } = useAuth();
  const { toast, confirmAction } = useToast();
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDriver, setEditingDriver] = useState<Driver | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    licenseNumber: '',
    licenseExpiry: '',
    badgeNumber: '',
    experienceYears: '5',
    status: 'ACTIVE' as 'ACTIVE' | 'ON_LEAVE' | 'INACTIVE',
    notes: '',
  });

  useEffect(() => {
    loadDrivers();
  }, []);

  const loadDrivers = async () => {
    try {
      setLoading(true);
      const res = await apiRequest<Driver[]>('/drivers');
      setDrivers(res);
    } catch (err: any) {
      console.error('Failed to fetch drivers:', err);
    } finally {
      setLoading(false);
    }
  };

  const openCreateModal = () => {
    setEditingDriver(null);
    setError(null);
    setFormData({
      name: '',
      phone: '',
      licenseNumber: '',
      licenseExpiry: '2029-12-31',
      badgeNumber: '',
      experienceYears: '5',
      status: 'ACTIVE',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (driver: Driver) => {
    setEditingDriver(driver);
    setError(null);
    setFormData({
      name: driver.name,
      phone: driver.phone,
      licenseNumber: driver.licenseNumber,
      licenseExpiry: driver.licenseExpiry || '',
      badgeNumber: driver.badgeNumber || '',
      experienceYears: String(driver.experienceYears ?? 1),
      status: driver.status,
      notes: driver.notes || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!formData.name.trim() || !formData.phone.trim() || !formData.licenseNumber.trim()) {
      setError('Driver Name, Mobile Number, and Driving License Number are required.');
      return;
    }

    try {
      setSaving(true);
      const payload = {
        name: formData.name.trim(),
        phone: formData.phone.trim(),
        licenseNumber: formData.licenseNumber.trim(),
        licenseExpiry: formData.licenseExpiry.trim() || null,
        badgeNumber: formData.badgeNumber.trim() || null,
        experienceYears: Number.parseInt(formData.experienceYears || '1', 10) || 1,
        status: formData.status,
        notes: formData.notes.trim() || null,
      };

      if (editingDriver) {
        await apiRequest(`/drivers/${editingDriver.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/drivers', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }

      setModalOpen(false);
      await loadDrivers();
    } catch (err: any) {
      setError(err.message || 'Failed to save driver record.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (driver: Driver) => {
    const confirmed = await confirmAction({
      title: 'Delete Driver',
      message: `Delete driver "${driver.name}" (${driver.licenseNumber})?`,
      confirmText: 'Delete',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await apiRequest(`/drivers/${driver.id}`, { method: 'DELETE' });
      toast.success(`Driver ${driver.name} removed.`);
      await loadDrivers();
    } catch (err: any) {
      toast.error(err.message || 'Could not delete driver.');
    }
  };

  const todayStr = new Date().toISOString().slice(0, 10);
  const in30DaysStr = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

  const isExpiringSoon = (expiry?: string | null) =>
    Boolean(expiry && expiry <= in30DaysStr && expiry >= todayStr);
  const isExpired = (expiry?: string | null) => Boolean(expiry && expiry < todayStr);

  const filteredDrivers = drivers.filter((d) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      d.name.toLowerCase().includes(q) ||
      d.phone.toLowerCase().includes(q) ||
      d.licenseNumber.toLowerCase().includes(q) ||
      (d.badgeNumber || '').toLowerCase().includes(q)
    );
  });

  const activeCount = drivers.filter((d) => d.status === 'ACTIVE').length;
  const leaveOrInactiveCount = drivers.filter((d) => d.status !== 'ACTIVE').length;
  const licenseWarningCount = drivers.filter(
    (d) => isExpired(d.licenseExpiry) || isExpiringSoon(d.licenseExpiry)
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-blue-600" />
            <span>Driver Master Roster (Transport Manager Only)</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Manage authorized campus drivers, licenses, duty availability, and automatic double-booking conflict prevention.
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-900 hover:bg-blue-800 dark:bg-amber-500 dark:hover:bg-amber-400 dark:text-slate-950 text-white text-xs font-bold shadow-md transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Campus Driver</span>
          </button>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Active Ready Drivers</span>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1">{activeCount}</div>
          <span className="text-[11px] text-slate-500">Available for Manager dispatch assignment</span>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">On Leave / Inactive</span>
          <div className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1">{leaveOrInactiveCount}</div>
          <span className="text-[11px] text-slate-500">Blocked automatically during approvals</span>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">License Alerts (&le;30d)</span>
          <div className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-1">{licenseWarningCount}</div>
          <span className="text-[11px] text-slate-500">Expiring or expired driving licenses</span>
        </div>
      </div>

      {/* Search */}
      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search driver by name, mobile, badge, or DL number..."
          className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs focus:ring-2 focus:ring-blue-500 outline-hidden"
        />
      </div>

      {loading ? (
        <div className="p-10 text-center text-xs text-slate-500 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
          Loading campus driver roster...
        </div>
      ) : filteredDrivers.length === 0 ? (
        <div className="p-10 text-center text-xs text-slate-500 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
          No drivers match your search. Click "Add Campus Driver" to add one.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredDrivers.map((d) => {
            const expired = isExpired(d.licenseExpiry);
            const expiringSoon = isExpiringSoon(d.licenseExpiry);

            return (
              <div
                key={d.id}
                className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">{d.name}</h3>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          d.status === 'ACTIVE'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : d.status === 'ON_LEAVE'
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {d.status.replace('_', ' ')}
                      </span>
                      {(expired || expiringSoon) && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" />
                          <span>{expired ? 'License Expired' : 'Expiring Soon'}</span>
                        </span>
                      )}
                    </div>

                    <div className="mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                      <div className="flex items-center gap-1.5 font-mono">
                        <Phone className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{d.phone}</span>
                        {d.badgeNumber && (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold">
                            Badge: {d.badgeNumber}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 font-mono">
                        <IdCard className="w-3.5 h-3.5 text-blue-600" />
                        <span>DL: {d.licenseNumber}</span>
                        {d.licenseExpiry && (
                          <span className="text-[11px] text-slate-500">• Valid till {d.licenseExpiry}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {isAdmin && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(d)}
                        title="Edit Driver"
                        className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(d)}
                        title="Delete Driver"
                        className="p-2 rounded-xl border border-rose-200 dark:border-rose-900/50 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {d.upcomingTrips && d.upcomingTrips.length > 0 && (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-blue-600" />
                      <span>Upcoming Assigned Trips ({d.upcomingTrips.length})</span>
                    </div>
                    {d.upcomingTrips.slice(0, 2).map((t) => (
                      <div key={t.id} className="text-[11px] text-slate-700 dark:text-slate-300 flex justify-between gap-2">
                        <span className="truncate font-medium">
                          {t.bookingId}: {t.eventName}
                        </span>
                        <span className="font-mono text-slate-500 shrink-0">
                          {t.bookingDate} ({t.startTime}-{t.endTime})
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {d.notes && <p className="text-[11px] text-slate-500 italic">{d.notes}</p>}
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-blue-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-sm">
                <ShieldCheck className="w-4 h-4" />
                <span>{editingDriver ? 'Edit Driver Details' : 'Add New Campus Driver'}</span>
              </div>
              <button type="button" onClick={() => setModalOpen(false)} className="text-white/80 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4">
              {error && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 font-semibold">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Driver Full Name *</label>
                  <input
                    type="text"
                    required
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="e.g. Ramesh Kumar S"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Mobile Number *</label>
                  <input
                    type="tel"
                    required
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    placeholder="e.g. +91 98450 11223"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Driving License Number *</label>
                  <input
                    type="text"
                    required
                    value={formData.licenseNumber}
                    onChange={(e) => setFormData({ ...formData, licenseNumber: e.target.value })}
                    placeholder="e.g. KA-51-2026-DRV001"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">License Expiry Date</label>
                  <input
                    type="date"
                    value={formData.licenseExpiry}
                    onChange={(e) => setFormData({ ...formData, licenseExpiry: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Badge Number</label>
                  <input
                    type="text"
                    value={formData.badgeNumber}
                    onChange={(e) => setFormData({ ...formData, badgeNumber: e.target.value })}
                    placeholder="e.g. SSCE-B01"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Duty Status</label>
                  <select
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
                  >
                    <option value="ACTIVE">ACTIVE (Available for Trips)</option>
                    <option value="ON_LEAVE">ON_LEAVE (Blocked from Trips)</option>
                    <option value="INACTIVE">INACTIVE</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Manager Notes (Optional)</label>
                <textarea
                  rows={2}
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="e.g. Heavy passenger bus specialist, highway & ghat route certified"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{saving ? 'Saving...' : editingDriver ? 'Update Driver' : 'Create Driver'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
