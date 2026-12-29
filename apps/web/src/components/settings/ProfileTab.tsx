'use client';

import { useState } from 'react';
import { useAuthStore } from '@/store/auth.store';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import { Save, Trash2, AlertTriangle } from 'lucide-react';

export default function ProfileTab() {
  const { user, logout } = useAuthStore();
  const router = useRouter();
  const [name, setName] = useState(user?.name || '');
  const [saving, setSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changing, setChanging] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const handleSave = async () => {
    setSaving(true);
    setProfileMsg(null);
    try {
      const { data } = await api.patch('/auth/profile', { name });
      setName(data.name);
      useAuthStore.setState((s) => ({ user: s.user ? { ...s.user, name: data.name } : null }));
      setProfileMsg({ ok: true, text: 'Name saved.' });
    } catch (err: any) {
      setProfileMsg({ ok: false, text: err?.response?.data?.message || 'Could not save. Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async () => {
    setChanging(true);
    setPasswordMsg(null);
    try {
      await api.post('/auth/change-password', { currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setPasswordMsg({ ok: true, text: 'Password changed.' });
    } catch (err: any) {
      setPasswordMsg({ ok: false, text: err?.response?.data?.message || 'Could not change the password. Please try again.' });
    } finally {
      setChanging(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirm !== 'DELETE') return;
    setDeleting(true);
    setDeleteError('');
    try {
      await api.delete('/auth/delete-account');
      logout();
      router.push('/');
    } catch (err: any) {
      setDeleteError(err?.response?.data?.message || 'Something went wrong. Please try again.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="max-w-lg space-y-6">
      {/* Profile Info */}
      <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100">
        <h3 className="font-bold text-slate-800 mb-6">Profile Information</h3>
        <div className="flex items-center gap-4 mb-6 pb-6 border-b border-slate-100">
          <div className="w-16 h-16 bg-blue-500 rounded-full flex items-center justify-center text-white text-2xl font-bold">
            {user?.name?.charAt(0).toUpperCase()}
          </div>
          <div>
            <p className="font-medium text-slate-800">{user?.name}</p>
            <p className="text-slate-500 text-sm">{user?.email}</p>
            {user?.isVerified
              ? <span className="text-xs text-green-600 font-medium">✓ Email verified</span>
              : <span className="text-xs text-amber-600 font-medium">⚠ Email not verified</span>
            }
          </div>
        </div>
        <div className="space-y-4">
          <div>
            <label htmlFor="profile-name" className="block text-sm font-medium text-slate-700 mb-1">Full Name</label>
            <input id="profile-name" type="text" autoComplete="name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)}
              className="w-full px-4 py-3 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm" />
          </div>
          <div>
            <label htmlFor="profile-email" className="block text-sm font-medium text-slate-700 mb-1">Email Address</label>
            <input id="profile-email" type="email" value={user?.email || ''} readOnly aria-describedby="profile-email-help"
              className="w-full px-4 py-3 rounded-lg border border-slate-200 bg-slate-50 text-slate-500 text-sm" />
            <p id="profile-email-help" className="text-xs text-slate-500 mt-1">To change your email, contact info@eworksocial.com.</p>
          </div>
          {profileMsg && <p role="status" className={`text-sm ${profileMsg.ok ? 'text-green-700' : 'text-red-600'}`}>{profileMsg.text}</p>}
          <button onClick={handleSave} disabled={saving || !name.trim() || name.trim() === user?.name}
            className="flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 transition disabled:opacity-50 disabled:cursor-not-allowed">
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save name'}
          </button>
        </div>
      </div>

      {/* Password */}
      <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100">
        <h3 className="font-bold text-slate-800 mb-4">Change Password</h3>
        <div className="space-y-4">
          <div>
            <label htmlFor="current-password" className="block text-sm font-medium text-slate-700 mb-1">Current Password</label>
            <input id="current-password" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-4 py-3 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm" />
          </div>
          <div>
            <label htmlFor="new-password" className="block text-sm font-medium text-slate-700 mb-1">New Password (at least 8 characters)</label>
            <input id="new-password" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-4 py-3 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm" />
          </div>
          {passwordMsg && <p role="status" className={`text-sm ${passwordMsg.ok ? 'text-green-700' : 'text-red-600'}`}>{passwordMsg.text}</p>}
          <button onClick={handleChangePassword} disabled={changing || !currentPassword || newPassword.length < 8}
            className="flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 transition disabled:opacity-50 disabled:cursor-not-allowed">
            {changing ? 'Changing...' : 'Change password'}
          </button>
        </div>
      </div>

      {/* Danger Zone */}
      <div className="bg-white rounded-xl p-6 shadow-sm border border-red-100">
        <h3 className="font-bold text-red-600 mb-2 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" /> Danger Zone
        </h3>
        <p className="text-slate-500 text-sm mb-4">
          Permanently delete your account and all associated data. This action cannot be undone.
        </p>
        <button
          onClick={() => setShowDeleteModal(true)}
          className="flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium border border-red-300 text-red-600 hover:bg-red-50 transition"
        >
          <Trash2 className="w-4 h-4" />
          Delete My Account
        </button>
      </div>

      {/* Delete Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 bg-red-100 rounded-full flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-red-600" />
              </div>
              <h3 className="font-bold text-slate-800 text-lg">Delete Account</h3>
            </div>
            <p className="text-slate-600 text-sm mb-2">This will permanently delete:</p>
            <ul className="text-slate-500 text-sm mb-4 space-y-1 list-disc pl-5">
              <li>Your account and profile</li>
              <li>All your workspaces and team members</li>
              <li>All scheduled posts and analytics data</li>
              <li>All CRM clients and leads</li>
            </ul>
            <p className="text-slate-700 text-sm font-medium mb-2">
              Type <span className="font-bold text-red-600">DELETE</span> to confirm:
            </p>
            <input
              type="text"
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
              placeholder="Type DELETE here"
              className="w-full px-4 py-3 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-red-400 text-sm mb-4"
            />
            {deleteError && (
              <p className="text-red-500 text-sm mb-4">{deleteError}</p>
            )}
            <div className="flex gap-3">
              <button
                onClick={() => { setShowDeleteModal(false); setDeleteConfirm(''); setDeleteError(''); }}
                className="flex-1 px-4 py-2.5 rounded-lg border border-slate-200 text-slate-600 text-sm font-medium hover:bg-slate-50 transition"
              >
                Cancel
              </button>
              <button
                onClick={handleDeleteAccount}
                disabled={deleteConfirm !== 'DELETE' || deleting}
                className="flex-1 px-4 py-2.5 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 transition disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {deleting ? 'Deleting...' : 'Delete Forever'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
