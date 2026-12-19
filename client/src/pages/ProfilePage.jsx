import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { getMyProfile, getEmployeeAssets, updateMyProfile } from '../api/employeesApi';
import {
  User, Mail, Building2, MapPin, Laptop,
  Calendar, PackageX, Loader2, Pencil, Home, Package
} from 'lucide-react';
import StatusPill from '../components/ui/StatusPill';
import Button from '../components/ui/Button';
import Badge from '../components/ui/Badge';
import PageHeader from '../components/ui/PageHeader';
import Pill from '../components/ui/Pill';
import Card, { CardBody, CardHeader } from '../components/ui/Card';
import EmptyState from '../components/ui/EmptyState';
import { Input } from '../components/ui/Field';
import toast from 'react-hot-toast';
import { workModeLabel } from '../utils/workMode';
import { formatDate } from '../utils/formatters';
import { getInitials } from '../utils/initials';
import { holdingLabel } from '../utils/stock';
import { useStockHoldings } from '../hooks/useStock';
import { roleLabel } from '../utils/roleLabel';

// Pill tone for the role chip on the profile card.
const roleTones = {
  admin: 'accent',
  hr: 'info',
  employee: 'success',
};

export default function ProfilePage() {
  const { user, setUser } = useAuth();
  const [profile, setProfile] = useState(null);
  const [assetError, setAssetError] = useState(false);
  const [assets, setAssets]   = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState(null);

  // Inline name editing state
  const [editingName, setEditingName]   = useState(false);
  const [nameValue, setNameValue]       = useState('');
  const [savingName, setSavingName]     = useState(false);

  // Bulk items (bags, cables…) held by the signed-in user, as on the dashboard.
  const { holdings: bulkHoldings, error: bulkError, refresh: retryBulk } = useStockHoldings(user?.id ? 'me' : null);

  const employeeId = user?.id;
  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [profileRes, assetsRes] = await Promise.all([
        getMyProfile(),
        getEmployeeAssets(employeeId).catch(() => null),
      ]);
      const p = profileRes.data?.data || profileRes.data;
      setProfile(p);
      setNameValue(p?.name || '');
      setAssetError(!assetsRes);
      setAssets(assetsRes?.data?.data || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load profile');
    } finally {
      setLoading(false);
    }
  }, [employeeId]);

  // Only the asset list failed: reload it without blanking the profile.
  const [retryingAssets, setRetryingAssets] = useState(false);
  const retryAssets = async () => {
    setRetryingAssets(true);
    try {
      const res = await getEmployeeAssets(employeeId);
      setAssets(res.data?.data || []);
      setAssetError(false);
    } catch {
      setAssetError(true);
    } finally {
      setRetryingAssets(false);
    }
  };

  useEffect(() => {
    if (user?.id) loadProfile();
  }, [user?.id, loadProfile]);

  const handleStartEditName = () => {
    setNameValue(profile?.name || '');
    setEditingName(true);
  };

  const handleCancelEditName = () => {
    setNameValue(profile?.name || '');
    setEditingName(false);
  };

  const handleSaveName = async () => {
    if (savingName) return;
    const trimmed = nameValue.trim();
    if (!trimmed) {
      toast.error('Name cannot be empty');
      return;
    }
    if (trimmed === profile?.name) {
      setEditingName(false);
      return;
    }
    setSavingName(true);
    try {
      const res = await updateMyProfile({ name: trimmed });
      const updated = res.data?.data;
      setProfile(prev => ({ ...prev, ...updated, name: updated?.name || trimmed }));
      setNameValue(updated?.name || trimmed);
      // Sync the name shown in TopBar — update AuthContext user if it stores name
      if (setUser) {
        setUser(prev => ({ ...prev, name: updated?.name || trimmed }));
      }
      setEditingName(false);
      toast.success('Name updated successfully');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update name');
    } finally {
      setSavingName(false);
    }
  };

  const handleNameKeyDown = (e) => {
    if (savingName || e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') handleSaveName();
    if (e.key === 'Escape') handleCancelEditName();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 text-accent animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-2xl mx-auto mt-8 p-4 rounded-xl bg-error/10 border border-error/20 text-error text-sm">
        <p role="alert">{error}</p>
        <Button className="mt-3" onClick={loadProfile}>Retry</Button>
      </div>
    );
  }

  const avatarChar = getInitials(profile?.name, profile?.email?.[0]?.toUpperCase() || 'U');
  const displayRole = roleLabel(profile, null);

  return (
    <div className="max-w-4xl mx-auto space-y-5 wrap-anywhere">
      {/* Page Header */}
      <PageHeader icon={User} title="My Profile" subtitle="Your account information and assigned assets." />

      {/* Profile Card */}
      <div className="bg-surface border border-border rounded-xl shadow-sm overflow-hidden">
        <div className="p-4 sm:p-6">
          <div className="flex flex-wrap gap-3 items-center pb-4 border-b border-border">
            <div className="size-14 rounded-full bg-accent/10 grid place-items-center text-accent text-lg font-bold" aria-hidden="true">
              {avatarChar}
            </div>
            <div className="min-w-0 flex-1 basis-36">
                {editingName ? (
                  <div className="flex flex-wrap gap-2">
                    <Input
                      type="text"
                      autoFocus autoComplete="name" readOnly={savingName}
                      value={nameValue}
                      onChange={e => setNameValue(e.target.value)}
                      onKeyDown={handleNameKeyDown}
                      maxLength={150}
                      aria-label="Name"
                      className="basis-full min-w-0"
                    />
                    <Button size="sm" onClick={handleSaveName} loading={savingName} disabled={!nameValue.trim()}>Save name</Button>
                    <Button size="sm" variant="secondary" onClick={handleCancelEditName} disabled={savingName}>Cancel</Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-semibold text-primary">{profile?.name || profile?.email}</h2>
                    <button
                      type="button"
                      aria-label="Edit name"
                      onClick={handleStartEditName}
                      className="shrink-0 size-11 grid place-items-center -m-1 rounded-md text-secondary hover:text-accent hover:bg-accent/10 transition cursor-pointer"
                      title="Edit name"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
            </div>
            <Pill size="md" tone={roleTones[profile?.role] || roleTones.employee}>
              {displayRole || 'Employee'}
            </Pill>
          </div>

          {/* Info Grid */}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,19rem),1fr))] gap-3 mt-4">
            {/* All other fields — read-only InfoRows */}
            <InfoRow icon={Mail} label="Email" value={profile?.email || '—'} />
            <InfoRow icon={Building2} label="Department" value={profile?.department || '—'} />
            <InfoRow
              icon={MapPin}
              label="Location"
              value={profile?.address
                ? `${profile.location} (${profile.address})`
                : (profile?.location || '—')}
            />
            <InfoRow
              icon={Home}
              label="Work mode"
              value={profile ? workModeLabel(profile.workMode) : '—'}
            />
            <InfoRow
              icon={Calendar}
              label="Member Since"
              value={profile?.createdAt ? formatDate(profile.createdAt) : '—'}
            />
          </div>

          {/* Hint text */}
          <p className="text-xs text-secondary mt-4 flex items-center gap-1.5">
            <Pencil className="w-3 h-3" aria-hidden="true" />
            Contact an administrator to change other account details.
          </p>
        </div>
      </div>

      {/* Assigned Assets */}
      <Card aria-labelledby="profile-assets-title">
        <CardHeader
          id="profile-assets-title"
          icon={Laptop}
          title="My Assigned Assets"
          actions={!assetError && <span className="text-xs text-secondary">{assets.length} item{assets.length !== 1 ? 's' : ''}</span>}
        />

        <CardBody>
          {assetError ? (
            <div role="alert" className="flex items-center gap-3 justify-between text-sm">
              Could not load assigned assets.
              <Button size="sm" variant="secondary" onClick={retryAssets} disabled={retryingAssets}>{retryingAssets ? 'Retrying…' : 'Retry'}</Button>
            </div>
          ) : assets.length === 0 ? (
            <EmptyState size="sm" icon={PackageX} title="No assets currently assigned to you." description={null} />
          ) : (
            <div className="space-y-3">
              {assets.map(asset => (
                <div key={asset.id} className="bg-base/80 p-3.5 rounded-xl border border-border/80 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 flex-1 basis-48 min-w-0">
                    <Badge
                      badgeChar={asset.categoryBadgeChar || asset.categoryName?.[0] || '?'}
                      color={asset.categoryColor}
                      title={asset.categoryName}
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-primary">{asset.name}</div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-secondary mt-1">
                        {asset.assetTag && <span className="font-mono text-accent">{asset.assetTag}</span>}
                        {asset.serialNumber && <span className="font-mono">S/N {asset.serialNumber}</span>}
                        {asset.model && <span className="wrap-anywhere">{asset.model}</span>}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap sm:flex-col sm:items-end gap-1.5">
                    <StatusPill status={asset.status} />
                    {asset.assignedDate && (
                      <span className="text-[11px] text-secondary flex items-center gap-1">
                        <Calendar className="w-3 h-3" aria-hidden="true" /> Assigned {formatDate(asset.assignedDate)}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      {/* Bulk items held (shown only when there are some, as on the dashboard) */}
      {bulkError && <div role="alert" className="flex items-center justify-between text-sm">{bulkError}
        <Button size="sm" variant="secondary" onClick={retryBulk}>Retry</Button></div>}
      {bulkHoldings.length > 0 && (
        <Card aria-labelledby="profile-bulk-items-title">
          <CardHeader
            id="profile-bulk-items-title"
            icon={Package}
            title="Other items"
            actions={<span className="text-xs text-secondary">{bulkHoldings.length} item{bulkHoldings.length !== 1 ? 's' : ''}</span>}
          />
          <ul className="p-4 space-y-2">
            {bulkHoldings.map((holding) => (
              <li key={holding.stockItemId} className="bg-base/80 px-3.5 py-2.5 rounded-xl border border-border/80 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="text-sm font-semibold text-primary break-words">{holdingLabel(holding)}</span>
                {holding.firstAssignedAt && (
                  <span className="text-[11px] text-secondary">Since {formatDate(holding.firstAssignedAt)}</span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

// Read-only info row
function InfoRow({ icon: Icon, label, value }) {
  return (
    <div className="flex items-start gap-3 p-3 rounded-xl bg-base/60 border border-border/40">
      <div className="w-8 h-8 rounded-lg bg-accent/10 flex items-center justify-center shrink-0 mt-0.5">
        <Icon className="w-4 h-4 text-accent" />
      </div>
      <div>
        <div className="text-[11px] font-semibold text-secondary uppercase tracking-wider">{label}</div>
        <div className="text-sm font-medium text-primary mt-0.5">{value}</div>
      </div>
    </div>
  );
}

