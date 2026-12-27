import { useCallback } from 'react';
import { getEmployees, createEmployee, restoreEmployee as restoreEmployeeApi, updateEmployeeRole, updateEmployeeDetails, grantEmployeeAccess, grantEmployeeGoogleAccess, resetEmployeePassword, revokeEmployeeAccess, unlockEmployeeSignIn } from '../api/employeesApi';
import { invalidateQueries, setQueryData } from '../utils/queryCache';
import useQuery, { errorMessageOf } from './useQuery';
import { listOf } from './useAssets';
import toast from 'react-hot-toast';
import { warningIcon } from '../utils/toastIcons';

const EMPTY = [];
export const EMPLOYEES_KEY = 'employees';
export const fetchEmployeesList = () => getEmployees().then(listOf);

// Saves answer with the bare employee row; merge what it has so the list is
// right at once, then reload quietly for the joined fields (role name,
// offboarding badge...).
const mergeEmployee = (updated) => {
  if (!updated?.id) return;
  setQueryData(EMPLOYEES_KEY, (prev) => prev.map((e) => (e.id === updated.id ? { ...e, ...updated } : e)));
};
const reloadEmployees = () => invalidateQueries(EMPLOYEES_KEY);

export default function useEmployees(enabled = true) {
  const { data, loading, refreshing, error, refetch } = useQuery(EMPLOYEES_KEY, fetchEmployeesList, { enabled });

  const updateEmployee = useCallback(async (id, data) => {
    try {
      const res = await updateEmployeeDetails(id, data);
      const updated = res?.data?.data;
      if (updated?.id) {
        mergeEmployee(updated);
        reloadEmployees();
      } else {
        await reloadEmployees();
      }
      toast.success('Employee details updated');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update employee');
      throw err;
    }
  }, []);

  const changeRoleInline = useCallback(async (employeeId, newRole) => {
    try {
      await updateEmployeeRole(employeeId, newRole);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update role');
      return false;
    }
    toast.success('Role updated successfully');
    try {
      await reloadEmployees();
    } catch {
      toast.error('Role updated, but the list could not refresh. Reload the page to see it.');
    }
    return true;
  }, []);

  const addEmployee = async (data) => {
    try {
      const res = await createEmployee(data);
      const newEmp = res.data?.data || res.data;
      setQueryData(EMPLOYEES_KEY, (prev = []) => [newEmp, ...prev]);
      reloadEmployees();
      toast.success('Employee profile created successfully');
      // e.g. the onboarding request could not be linked; the employee exists.
      const warnings = Array.isArray(res.data?.warnings) ? res.data.warnings : [];
      warnings.forEach((warning) => toast(warning, { icon: warningIcon(), duration: 8000 }));
      // Return full response so caller can access temporaryPassword if present
      return res.data;
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'Failed to add employee');
      throw err;
    }
  };

  const restoreEmployee = async (id, data) => {
    try {
      const res = await restoreEmployeeApi(id, data);
      await reloadEmployees();
      toast.success(`${res.data?.data?.name || 'Employee'} is back in the directory`);
      (res.data?.warnings || []).forEach((warning) => toast(warning, { icon: warningIcon(), duration: 8000 }));
      return res.data;
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'Failed to restore employee');
      throw err;
    }
  };

  // `quiet` skips the success toast when the caller already reports the
  // save (e.g. Edit Employee saves details and role in one go).
  const changeRole = async (id, role, { quiet = false } = {}) => {
    try {
      const res = await updateEmployeeRole(id, role);
      await reloadEmployees();
      if (!quiet) toast.success('Employee role updated');
      return res.data?.data || res.data;
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'Failed to update role');
      throw err;
    }
  };

  const grantAccess = async (id, role) => {
    try {
      const res = await grantEmployeeAccess(id, role);
      await reloadEmployees();
      toast.success('Login access granted');
      return res.data; // Return the full response to access temporaryPassword
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'Failed to grant access');
      throw err;
    }
  };

  // Resolves to the temporary password, which the server returns only once.
  const resetPassword = async (id) => {
    try {
      const res = await resetEmployeePassword(id);
      toast.success('Password reset; the employee has been signed out');
      return res.data?.temporaryPassword ?? res.data?.data?.temporaryPassword;
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'Failed to reset password');
      throw err;
    }
  };

  const revokeAccess = async (id) => {
    try {
      const res = await revokeEmployeeAccess(id);
      const updated = res.data?.data;
      if (updated?.id) {
        mergeEmployee(updated);
        reloadEmployees();
      } else {
        await reloadEmployees();
      }
      toast.success('Login access revoked');
      return updated;
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'Failed to revoke access');
      throw err;
    }
  };

  // Lets a locked-out employee try signing in again straight away.
  const unlockSignIn = async (id) => {
    try {
      const res = await unlockEmployeeSignIn(id);
      const updated = res.data?.data;
      if (updated?.id) {
        mergeEmployee({ ...updated, lockedUntil: updated.lockedUntil ?? null });
        reloadEmployees();
      } else {
        setQueryData(EMPLOYEES_KEY, (prev) => prev.map((e) => (e.id === id ? { ...e, lockedUntil: null } : e)));
        await reloadEmployees();
      }
      toast.success('Sign-in unlocked; they can try again now');
      return updated;
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'Failed to unlock sign-in');
      throw err;
    }
  };

  // TESTING ONLY — remove when production Google Workspace flow is implemented
  const grantGoogleAccess = async (id) => {
    try {
      const res = await grantEmployeeGoogleAccess(id);
      await reloadEmployees();
      toast.success('Google login access granted');
      return res.data;
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to grant Google access');
      throw err;
    }
  };

  return {
    employees: Array.isArray(data) ? data : EMPTY,
    loading,
    refreshing,
    error: errorMessageOf(error, 'Failed to load employees'),
    refresh: refetch,
    addEmployee,
    restoreEmployee,
    updateEmployee,
    changeRoleInline,
    changeRole,
    grantAccess,
    grantGoogleAccess,
    resetPassword,
    revokeAccess,
    unlockSignIn,
  };
}
