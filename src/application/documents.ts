import { runrunitFetch, runrunitFetchBinary } from '../adapters/driven/api.js';

export type TaskDocument = {
  id: number;
  type: string;
  data_file_name: string;
  data_content_type: string;
  file_name: string;
  file_size: number;
  file_extension: string;
  uploaded_at?: string;
  uploader_id?: string;
  uploader_name?: string;
  is_shared: boolean;
  remote_icon_url?: string | null;
};

export async function listTaskDocuments(taskId: number): Promise<TaskDocument[]> {
  return runrunitFetch<TaskDocument[]>(`/tasks/${taskId}/documents`);
}

export async function downloadDocument(documentId: number): Promise<{
  buffer: Buffer;
  contentType: string;
  filename: string;
}> {
  const doc = await runrunitFetch<TaskDocument>(`/documents/${documentId}`);
  const { buffer, contentType } = await runrunitFetchBinary(`/documents/${documentId}/download`);
  return {
    buffer,
    contentType,
    filename: doc.file_name || `document-${documentId}`,
  };
}
