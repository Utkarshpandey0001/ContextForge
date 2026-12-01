ALTER TABLE documents DROP CONSTRAINT documents_workspace_content_unique;
CREATE INDEX documents_workspace_content_hash_idx ON documents(workspace_id, content_hash);
