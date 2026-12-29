import api from '@/lib/api';

export async function getPostsAction(workspaceId: string) {
  const res = await api.get(`/scheduler/posts?workspaceId=${workspaceId}`);
  return res.data;
}

export async function createPostAction(data: any) {
  const res = await api.post('/scheduler/posts', data);
  return res.data;
}

export async function updatePostAction(id: string, data: any) {
  const res = await api.patch(`/scheduler/posts/${id}`, data);
  return res.data;
}

export async function deletePostAction(id: string) {
  const res = await api.delete(`/scheduler/posts/${id}`);
  return res.data;
}

export async function retryPostAction(postId: string) {
  const res = await api.post(`/scheduler/posts/${postId}/retry`);
  return res.data;
}

export async function publishNowAction(postId: string) {
  const res = await api.post(`/scheduler/posts/${postId}/publish-now`);
  return res.data;
}

// Now pulls REAL connected accounts from social module
export async function getSocialAccountsAction(workspaceId: string) {
  const res = await api.get(`/social/accounts?workspaceId=${workspaceId}`);
  return res.data;
}

export async function getArchivedPostsAction(workspaceId: string): Promise<any[]> {
  const res = await api.get(`/scheduler/posts?workspaceId=${workspaceId}&archived=1`);
  // Only trust rows that really are archived (an older API ignores the parameter).
  return (res.data || []).filter((p: any) => p.archivedAt);
}

export async function archivePostsAction(workspaceId: string, ids: string[]): Promise<{ archived: number; unscheduled: number; skipped: number }> {
  const res = await api.post('/scheduler/posts/archive', { workspaceId, ids });
  return res.data;
}

export async function unarchivePostsAction(workspaceId: string, ids: string[]): Promise<{ restored: number }> {
  const res = await api.post('/scheduler/posts/unarchive', { workspaceId, ids });
  return res.data;
}
