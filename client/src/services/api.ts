const API_BASE = ((import.meta as any).env?.VITE_API_URL as string) || '/api';

export function getAuthToken(): string | null {
  return sessionStorage.getItem('token');
}

export function setAuthToken(token: string) {
  sessionStorage.setItem('token', token);
  // Ensure any legacy shared token in localStorage never leaks across tabs
  localStorage.removeItem('token');
}

export function clearAuthToken() {
  sessionStorage.removeItem('token');
  localStorage.removeItem('token');
}

export async function apiRequest<T = any>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  });

  const contentType = response.headers.get('content-type');
  let data: any;

  if (contentType && contentType.includes('application/json')) {
    data = await response.json();
  } else if (contentType && contentType.includes('text/csv')) {
    data = await response.text();
  } else {
    data = await response.text();
  }

  if (!response.ok) {
    const errorMsg = data?.error || (typeof data === 'string' ? data : 'An unexpected error occurred');
    const err = new Error(errorMsg) as Error & { fieldErrors?: Record<string, string>; status?: number; data?: any };
    if (data && typeof data === 'object') {
      err.fieldErrors = data.fieldErrors;
      err.data = data;
    }
    err.status = response.status;
    throw err;
  }

  return data as T;
}

export async function downloadFile(endpoint: string, filename: string): Promise<void> {
  const token = getAuthToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    headers,
  });

  if (!response.ok) {
    let errorMsg = 'Failed to download file. Please ensure you are logged in with appropriate privileges.';
    try {
      const errJson = await response.json();
      if (errJson?.error) errorMsg = errJson.error;
    } catch {}
    throw new Error(errorMsg);
  }

  const blob = await response.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(url);
}

export const downloadCsvFile = downloadFile;

