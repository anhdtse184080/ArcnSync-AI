import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Bell, Plus, UserCog } from 'lucide-react';
import { Header } from '@/components/layout';
import { useDemoWorkspace } from '@/hooks/useDemoWorkspace';
import { ApiError } from '@/services/authService';
import { assignLeadDesigner, type ProjectDesignerRef } from '@/features/projects/projectApi';
import { RoomAssignmentsTab } from '@/features/projects/RoomAssignmentsTab';
import { toast } from '@/components/ui';

export const StaffProjectDetail: React.FC = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const workspace = useDemoWorkspace();
  const project = workspace.projects.find((item) => item.id === params.get('projectId')) ?? workspace.projects[0];
  const projectId = params.get('projectId') ?? '';
  const hasValidProjectId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(projectId);

  // Lead Designer thật, được gán qua API — khi null thì hiển thị tên demo.
  const [assignedDesigner, setAssignedDesigner] = useState<ProjectDesignerRef | null>(null);
  const [showAssignForm, setShowAssignForm] = useState(false);
  const [designerIdInput, setDesignerIdInput] = useState('');
  const [assigning, setAssigning] = useState(false);

  const handleAssignDesigner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasValidProjectId) {
      toast.error('Mã dự án không hợp lệ.');
      return;
    }
    const designerId = designerIdInput.trim();
    if (!designerId) {
      toast.error('Vui lòng nhập Designer ID (UUID).');
      return;
    }

    setAssigning(true);
    try {
      const updated = await assignLeadDesigner(projectId, { designerId });
      setAssignedDesigner(updated.designer);
      setShowAssignForm(false);
      setDesignerIdInput('');
      toast.success('Phân công Lead Designer thành công!');
    } catch (err) {
      let message = 'Có lỗi xảy ra. Vui lòng thử lại.';
      if (err instanceof ApiError) {
        if (err.status === 404 && err.code === 'DESIGNER_NOT_FOUND') {
          message = 'Không tìm thấy designer.';
        } else if (err.status === 422 && err.code === 'USER_NOT_ACTIVE') {
          message = 'Tài khoản Designer chưa active.';
        } else if (err.status === 422 && err.code === 'DESIGNER_NOT_AVAILABLE') {
          message = 'Designer hiện không nhận dự án mới.';
        } else if (err.status === 422 && (err.code === 'PROJECT_CLOSED' || err.code === 'INVALID_PROJECT_STATUS')) {
          message = 'Dự án đã kết thúc, không thể phân công.';
        } else {
          message = err.message;
        }
      }
      toast.error(message);
    } finally {
      setAssigning(false);
    }
  };

  const members = [
    { role: 'Homeowner', person: project?.homeowner ?? 'Homeowner', type: 'External', typeBg: 'bg-slate-100 text-slate-600', access: 'View · Comment · Approve', hasAction: false, actionText: '' },
    { role: 'Lead Designer', person: assignedDesigner?.fullName ?? project?.designer ?? 'Unassigned', type: 'Company', typeBg: 'bg-sand-100 text-ink', access: 'Edit design · Versions', hasAction: true, actionText: 'Change' },
    { role: 'Staff coordinator', person: project?.staff ?? 'Tran Nam', type: 'Company', typeBg: 'bg-sand-100 text-ink', access: 'Contract · Billing', hasAction: false, actionText: '' },
    { role: 'Supplier partner', person: 'Noi That Viet', type: 'Partner', typeBg: 'bg-purple-50 text-purple-600', access: 'Catalog · Quotes', hasAction: true, actionText: 'Remove' },
  ];
  const [extraMembers, setExtraMembers] = useState<Array<{role:string;person:string;type:string;typeBg:string;access:string;hasAction:boolean;actionText:string}>>([]);
  // Supplier list data.
  const [suppliers, setSuppliers] = useState([
    {
      name: 'Noi That Viet',
      category: 'Furniture',
      isAdded: true,
    },
    {
      name: 'Viglacera Tiles',
      category: 'Floor & wall tiles',
      isAdded: false,
    },
    {
      name: 'Sang Lighting',
      category: 'Lighting',
      isAdded: false,
    },
  ]);

  // Add role form state.
  const [selectedRole, setSelectedRole] = useState('Designer');
  const [selectedPerson, setSelectedPerson] = useState('');
  const [selectedAccess, setSelectedAccess] = useState('Edit design');

  const handleAddMember = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPerson) return;

    setExtraMembers([
      ...extraMembers,
      {
        role: selectedRole,
        person: selectedPerson,
        type: 'Company',
        typeBg: 'bg-sand-100 text-ink',
        access: selectedAccess,
        hasAction: true,
        actionText: 'Change',
      },
    ]);
    setSelectedPerson('');
  };

  return (
    <div className="min-h-screen bg-sand-50/60 font-sans flex flex-col justify-between">
      <Header role="staff" />

      {/* Main Content */}
      <main className="w-full max-w-[1440px] mx-auto px-6 lg:px-12 py-10 flex-1">
        {/* Title & Top Action */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-3xl font-extrabold text-ink tracking-tight">
              Project team & roles
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              {project?.name} · {project?.status}
            </p>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => navigate('/staff-addendum')}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-surface border border-line hover:bg-sand-50 text-slate-700 font-bold text-xs rounded-xl transition cursor-pointer"
            >
              <Plus size={14} />
              <span>Create addendum</span>
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-brand hover:bg-brand-hover text-white font-bold text-xs rounded-xl shadow-md transition cursor-pointer"
            >
              <Bell size={14} />
              <span>Notify team</span>
            </button>
          </div>
        </div>

        {/* 2 Columns Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* LEFT COLUMN (2 cols): Role list and add role form */}
          <div className="lg:col-span-2 space-y-6">
            {/* Box 1: Roles on this project */}
            <div className="bg-surface rounded-2xl border border-line shadow-sm p-6">
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-base font-bold text-ink">
                  Roles on this project
                </h2>
                <span className="px-3 py-1 bg-slate-100 text-slate-600 text-xs font-semibold rounded-full">
                  {members.length + extraMembers.length} members
                </span>
              </div>

              {/* Table Roles */}
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-line text-[11px] font-bold text-subtext uppercase tracking-wider bg-sand-50/80">
                      <th className="py-3 px-4 rounded-l-xl">ROLE</th>
                      <th className="py-3 px-4">PERSON</th>
                      <th className="py-3 px-4">TYPE</th>
                      <th className="py-3 px-4">ACCESS</th>
                      <th className="py-3 px-4 rounded-r-xl text-right"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {[...members, ...extraMembers].map((item, idx) => (
                      <tr key={idx} className="hover:bg-sand-50/50 transition">
                        <td className="py-4 px-4 font-bold text-ink">
                          {item.role}
                        </td>
                        <td className="py-4 px-4 font-medium text-slate-700">
                          {item.person}
                        </td>
                        <td className="py-4 px-4">
                          <span
                            className={`inline-block px-2.5 py-0.5 rounded-md text-[11px] font-semibold ${item.typeBg}`}
                          >
                            {item.type}
                          </span>
                        </td>
                        <td className="py-4 px-4 text-slate-500 font-medium">
                          {item.access}
                        </td>
                        <td className="py-4 px-4 text-right">
                          {item.hasAction && (
                            <button
                              type="button"
                              onClick={() => {
                                if (item.role === 'Lead Designer') setShowAssignForm((v) => !v);
                              }}
                              className="px-3 py-1 border border-line hover:bg-sand-50 text-slate-700 font-bold text-[11px] rounded-lg transition"
                            >
                              {item.actionText}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {showAssignForm && (
                <form onSubmit={(e) => void handleAssignDesigner(e)} className="mt-5 rounded-xl border border-line bg-sand-50/60 p-4">
                  <div className="mb-3 flex items-center gap-2 text-xs font-bold text-slate-700">
                    <UserCog size={14} />
                    <span>Phân công Lead Designer</span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <input
                      type="text"
                      value={designerIdInput}
                      onChange={(e) => setDesignerIdInput(e.target.value)}
                      placeholder="Designer ID (UUID)"
                      disabled={assigning}
                      className="flex-1 px-3 py-2.5 bg-surface border border-control bg-sand-100 rounded-xl text-xs font-medium text-ink focus:outline-none focus:ring-2 focus-visible:ring-brand"
                    />
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={assigning}
                        className="inline-flex items-center gap-2 px-4 py-2.5 bg-brand hover:bg-brand-hover text-white font-bold text-xs rounded-xl shadow-sm transition disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {assigning && (
                          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                        )}
                        {assigning ? 'Đang lưu…' : 'Lưu phân công'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowAssignForm(false);
                          setDesignerIdInput('');
                        }}
                        disabled={assigning}
                        className="px-4 py-2.5 border border-line hover:bg-sand-50 text-slate-700 font-bold text-xs rounded-xl transition"
                      >
                        Huỷ
                      </button>
                    </div>
                  </div>
                </form>
              )}
            </div>

            {/* Box 1b: Room assignments (view-only for Staff — chỉnh sửa chỉ dành cho Lead Designer) */}
            {hasValidProjectId && <RoomAssignmentsTab projectId={projectId} leadDesignerId={assignedDesigner?.id ?? null} />}

            {/* Box 2: Add role to project */}
            <div className="bg-surface rounded-2xl border border-line shadow-sm p-6">
              <h2 className="text-base font-bold text-ink mb-4">
                Add role to project
              </h2>

              <form onSubmit={handleAddMember}>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1.5">
                      Role
                    </label>
                    <select
                      value={selectedRole}
                      onChange={(e) => setSelectedRole(e.target.value)}
                      className="w-full px-3 py-2.5 bg-surface border border-control bg-sand-100 rounded-xl text-xs font-medium text-ink focus:outline-none focus:ring-2 focus-visible:ring-brand"
                    >
                      <option value="Designer">Designer</option>
                      <option value="Lead Designer">Lead Designer</option>
                      <option value="Support Designer">Support Designer</option>
                      <option value="Supplier partner">Supplier partner</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1.5">
                      Person
                    </label>
                    <select
                      value={selectedPerson}
                      onChange={(e) => setSelectedPerson(e.target.value)}
                      className="w-full px-3 py-2.5 bg-surface border border-control bg-sand-100 rounded-xl text-xs font-medium text-ink focus:outline-none focus:ring-2 focus-visible:ring-brand"
                    >
                      <option value="">Select employee...</option>
                      <option value="Le Trang">Le Trang</option>
                      <option value="Hoang Nam">Hoang Nam</option>
                      <option value="Viglacera Tiles">Viglacera Tiles</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1.5">
                      Access level
                    </label>
                    <select
                      value={selectedAccess}
                      onChange={(e) => setSelectedAccess(e.target.value)}
                      className="w-full px-3 py-2.5 bg-surface border border-control bg-sand-100 rounded-xl text-xs font-medium text-ink focus:outline-none focus:ring-2 focus-visible:ring-brand"
                    >
                      <option value="Edit design">Edit design</option>
                      <option value="View only">View only</option>
                      <option value="Full access">Full access</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-brand hover:bg-brand-hover text-white font-bold text-xs rounded-xl shadow-sm transition"
                  >
                    <Plus size={14} />
                    <span>Add to project</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedPerson('')}
                    className="px-4 py-2.5 border border-line hover:bg-sand-50 text-slate-700 font-bold text-xs rounded-xl transition"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          </div>

          {/* RIGHT COLUMN (1 col): Project snapshot and supplier partners */}
          <div className="space-y-6">
            {/* Box 1: Project snapshot */}
            <div className="bg-surface rounded-2xl border border-line shadow-sm p-6 space-y-3.5">
              <h2 className="text-base font-bold text-ink mb-2">
                Project snapshot
              </h2>

              <div className="flex justify-between items-center text-xs">
                <span className="text-slate-500">Type</span>
                <span className="font-bold text-ink">Townhouse (Nhà phố)</span>
              </div>

              <div className="flex justify-between items-center text-xs">
                <span className="text-slate-500">Area</span>
                <span className="font-bold text-ink">80 m² · 3 floors</span>
              </div>

              <div className="flex justify-between items-center text-xs">
                <span className="text-slate-500">Budget</span>
                <span className="font-bold text-ink">VND 600–900M</span>
              </div>

              <div className="flex justify-between items-center text-xs">
                <span className="text-slate-500">Package</span>
                <span className="font-bold text-ink">Standard · 3 rounds</span>
              </div>

              <div className="flex justify-between items-center text-xs pt-1">
                <span className="text-slate-500">Timeline</span>
                <span className="font-bold text-ink">10 weeks</span>
              </div>
            </div>

            {/* Box 2: Supplier partners */}
            <div className="bg-surface rounded-2xl border border-line shadow-sm p-6">
              <h2 className="text-base font-bold text-ink mb-4">
                Supplier partners
              </h2>

              <div className="space-y-4">
                {suppliers.map((sup, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between pb-3 border-b border-line last:border-none last:pb-0"
                  >
                    <div>
                      <h4 className="text-xs font-bold text-ink">{sup.name}</h4>
                      <p className="text-[11px] text-slate-500">{sup.category}</p>
                    </div>

                    {sup.isAdded ? (
                      <span className="px-3 py-1 bg-emerald-50 text-emerald-600 font-bold text-[11px] rounded-full">
                        Added
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          const updated = [...suppliers];
                          updated[idx].isAdded = true;
                          setSuppliers(updated);
                        }}
                        className="px-3 py-1 bg-sand-100 hover:bg-blue-100 text-brand-text font-bold text-xs rounded-lg transition"
                      >
                        Add
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </main>

    </div>
  );
};

export default StaffProjectDetail;
