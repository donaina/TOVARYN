-- An institution's notifications, newest first (issue #183).
CREATE INDEX notification_request_recent_idx
    ON notification_request (tenant_id, created_at DESC, id DESC);
