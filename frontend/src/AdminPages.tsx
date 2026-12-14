import React, { useState } from 'react';
import { api } from './store';

function errMsg(e: any) {
  return e?.data?.detail || 'Request failed.';
}

export function AdministrationPage({ currentUserId }: { currentUserId: number }) {
  const usersQ = api.useReadQuery('admin/users/');
  const mastersQ = api.useReadQuery('masters/');
  const [write] = api.useWriteMutation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [department, setDepartment] = useState('');
  const [isSuper, setIsSuper] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [showDept, setShowDept] = useState(false);
  const [deptName, setDeptName] = useState('');
  const [msg, setMsg] = useState('');

  const depts = (mastersQ.data || []).filter((m: any) => m.kind === 'department');

  const createUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await write({
        url: 'admin/users/',
        body: {
          username,
          password,
          email,
          department: department ? Number(department) : null,
          is_superuser: isSuper,
        },
      }).unwrap();
      setUsername('');
      setPassword('');
      setEmail('');
      setDepartment('');
      setIsSuper(false);
      setShowAdd(false);
      setMsg('User created.');
    } catch (err) {
      setMsg(errMsg(err));
    }
  };

  const patchUser = async (body: Record<string, any>) => {
    try {
      await write({ url: 'admin/users/', method: 'PATCH', body }).unwrap();
      setMsg('User updated.');
    } catch (err) {
      setMsg(errMsg(err));
    }
  };

  const createDept = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = deptName.trim();
    if (!name) return;
    try {
      await write({ url: 'masters/', body: { kind: 'department', name } }).unwrap();
      setDeptName('');
      setShowDept(false);
      setMsg(`Department "${name}" added.`);
    } catch (err) {
      setMsg(errMsg(err));
    }
  };

  return (
    <section className="admin-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">SYSTEM MANAGEMENT</p>
          <h1>Administration — Users &amp; Departments</h1>
        </div>
        <div className="actions">
          <button type="button" onClick={() => setShowAdd(true)}>
            + Add user
          </button>
          <button type="button" onClick={() => setShowDept(true)}>
            New Dept
          </button>
        </div>
      </div>

      {showDept && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="New Department"
          onClick={e => {
            if (e.target === e.currentTarget) setShowDept(false);
          }}
        >
          <div className="modal-card">
            <div className="modal-head">
              <h2>New Department</h2>
              <button type="button" className="modal-close" aria-label="Close" onClick={() => setShowDept(false)}>
                ×
              </button>
            </div>
            <form className="modal-form" onSubmit={e => void createDept(e)}>
              <label>
                Department name
                <input required placeholder="e.g. Logistics" value={deptName} onChange={e => setDeptName(e.target.value)} />
              </label>
              <div className="modal-actions">
                <button type="button" className="modal-cancel" onClick={() => setShowDept(false)}>
                  Cancel
                </button>
                <button type="submit">Add department</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showAdd && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Add new user"
          onClick={e => {
            if (e.target === e.currentTarget) setShowAdd(false);
          }}
        >
          <div className="modal-card">
            <div className="modal-head">
              <h2>Add new user</h2>
              <button type="button" className="modal-close" aria-label="Close" onClick={() => setShowAdd(false)}>
                ×
              </button>
            </div>
            <form className="modal-form" onSubmit={e => void createUser(e)}>
              <label>
                Username
                <input required placeholder="Enter username" value={username} onChange={e => setUsername(e.target.value)} />
              </label>
              <label>
                Password
                <input required type="password" placeholder="Enter password" value={password} onChange={e => setPassword(e.target.value)} />
              </label>
              <label>
                Email (optional)
                <input type="email" placeholder="user@DocNexa.in" value={email} onChange={e => setEmail(e.target.value)} />
              </label>
              <label>
                Department
                <select value={department} onChange={e => setDepartment(e.target.value)}>
                  <option value="">No department</option>
                  {depts.map((d: any) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="modal-check">
                <input type="checkbox" checked={isSuper} onChange={e => setIsSuper(e.target.checked)} />
                Grant administrator access
              </label>
              <div className="modal-actions">
                <button type="button" className="modal-cancel" onClick={() => setShowAdd(false)}>
                  Cancel
                </button>
                <button type="submit">Add user</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {msg && <p className="action-message">{msg}</p>}

      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>Username</th>
              <th>Email</th>
              <th>Department</th>
              <th>Role</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {(usersQ.data || []).map((u: any) => (
              <tr key={u.id}>
                <td>{u.id}</td>
                <td><strong>{u.username}</strong></td>
                <td>{u.email || '—'}</td>
                <td>
                  <select
                    aria-label={`Department for ${u.username}`}
                    value={u.department ?? ''}
                    onChange={e => void patchUser({ id: u.id, department: e.target.value ? Number(e.target.value) : null })}
                  >
                    <option value="">Not assigned</option>
                    {depts.map((d: any) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td>{u.is_superuser ? 'Admin' : 'User'}</td>
                <td>
                  <span className="status">{u.is_active ? 'Active' : 'Inactive'}</span>
                </td>
                <td className="actions">
                  <button
                    type="button"
                    disabled={u.id === currentUserId}
                    onClick={() => void patchUser({ id: u.id, is_active: !u.is_active })}
                  >
                    {u.is_active ? 'Disable' : 'Enable'}
                  </button>
                  <button
                    type="button"
                    disabled={u.id === currentUserId}
                    onClick={() => void patchUser({ id: u.id, is_superuser: !u.is_superuser })}
                  >
                    {u.is_superuser ? 'Make user' : 'Make admin'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function WorkflowsPage() {
  const wfQ = api.useReadQuery('workflows/');
  const mastersQ = api.useReadQuery('masters/');
  const usersQ = api.useReadQuery('users/');
  const [write] = api.useWriteMutation();
  const [name, setName] = useState('');
  const [keyword, setKeyword] = useState('');
  const [docType, setDocType] = useState('');
  const [tag, setTag] = useState('');
  const [approvers, setApprovers] = useState('');
  const [msg, setMsg] = useState('');

  const masters = mastersQ.data || [];
  const types = masters.filter((m: any) => m.kind === 'type');
  const tags = masters.filter((m: any) => m.kind === 'tag');
  const userMap = new Map<number, string>((usersQ.data || []).map((u: any) => [u.id, u.username]));

  const createWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    const approverIds = approvers
      .split(',')
      .map(x => Number(x.trim()))
      .filter(x => x > 0);
    try {
      await write({
        url: 'workflows/',
        body: {
          name,
          keyword,
          document_type: docType ? Number(docType) : null,
          tag: tag ? Number(tag) : null,
          approvers: approverIds,
          enabled: true,
        },
      }).unwrap();
      setName('');
      setKeyword('');
      setDocType('');
      setTag('');
      setApprovers('');
      setMsg('Workflow created.');
    } catch (err) {
      setMsg(errMsg(err));
    }
  };

  const toggleWorkflow = async (w: any) => {
    try {
      await write({ url: 'workflows/', method: 'PATCH', body: { id: w.id, enabled: !w.enabled } }).unwrap();
      setMsg('Workflow updated.');
    } catch (err) {
      setMsg(errMsg(err));
    }
  };

  const deleteWorkflow = async (id: number) => {
    try {
      await write({ url: 'workflows/', method: 'DELETE', body: { id } }).unwrap();
      setMsg('Workflow deleted.');
    } catch (err) {
      setMsg(errMsg(err));
    }
  };

  return (
    <section className="workflows-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">AUTOMATION RULES</p>
          <h1>Workflows</h1>
        </div>
      </div>

      <p className="detail-hint" style={{ marginBottom: 12 }}>
        Available users for approvers: {(usersQ.data || []).map((u: any) => `${u.id}: ${u.username}`).join(', ') || 'None'}
      </p>

      <form className="actions" onSubmit={e => void createWorkflow(e)}>
        <input required placeholder="Rule name" value={name} onChange={e => setName(e.target.value)} />
        <input placeholder="Keyword match" value={keyword} onChange={e => setKeyword(e.target.value)} />
        <select value={docType} onChange={e => setDocType(e.target.value)}>
          <option value="">Any document type</option>
          {types.map((t: any) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <select value={tag} onChange={e => setTag(e.target.value)}>
          <option value="">No auto-tag</option>
          {tags.map((t: any) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <input placeholder="Approver IDs (e.g. 2,3)" value={approvers} onChange={e => setApprovers(e.target.value)} />
        <button type="submit">Create workflow</button>
      </form>

      {msg && <p className="action-message">{msg}</p>}

      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>Name</th>
              <th>Keyword</th>
              <th>Type</th>
              <th>Tag</th>
              <th>Approvers</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {(wfQ.data || []).map((w: any) => (
              <tr key={w.id}>
                <td>{w.id}</td>
                <td><strong>{w.name}</strong></td>
                <td>{w.keyword || '—'}</td>
                <td>{w.document_type_name || '—'}</td>
                <td>{w.tag_name || '—'}</td>
                <td>{(w.approvers || []).map((id: number) => userMap.get(id) || `#${id}`).join(' → ') || '—'}</td>
                <td>
                  <span className="status">{w.enabled ? 'Enabled' : 'Disabled'}</span>
                </td>
                <td className="actions">
                  <button type="button" onClick={() => void toggleWorkflow(w)}>
                    {w.enabled ? 'Disable' : 'Enable'}
                  </button>
                  <button type="button" onClick={() => void deleteWorkflow(w.id)}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
            {wfQ.data && wfQ.data.length === 0 && (
              <tr>
                <td className="empty-state" colSpan={8}>
                  <strong>No workflows yet</strong>
                  <span>Create a rule above to auto-tag or route matching documents for approval.</span>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
