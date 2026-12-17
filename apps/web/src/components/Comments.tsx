"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { EmptyState, useToast } from "@ssa/ui";
import type { CommentDTO } from "@ssa/shared";
import { api } from "@/lib/client-api";
import { useSession } from "@/lib/session";
import { avatarSrc, timeAgo } from "@/lib/format";

const MAX_LENGTH = 1200;

export function Comments({ animeId }: { animeId: number }) {
  const toast = useToast();
  const { user, profile } = useSession();
  const [comments, setComments] = useState<CommentDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api
      .comments(animeId)
      .then((response) => {
        setComments(response.items);
        setError(null);
      })
      .catch((cause) => setError((cause as Error).message || "Could not load comments"));
  }, [animeId]);

  useEffect(() => {
    load();
  }, [load]);

  const ownProfileIds = new Set((user?.profiles ?? []).map((entry) => entry.id));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const text = body.trim();
    if (!text || !profile) return;
    setBusy(true);
    try {
      const { comment } = await api.addComment({ profileId: profile.id, animeId, body: text });
      setComments((current) => [comment, ...(current ?? [])]);
      setBody("");
    } catch (cause) {
      toast.error((cause as Error).message || "Could not post the comment");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    const previous = comments;
    setComments((current) => (current ?? []).filter((entry) => entry.id !== id));
    try {
      await api.deleteComment(id);
    } catch (cause) {
      setComments(previous ?? []);
      toast.error((cause as Error).message || "Could not delete the comment");
    }
  };

  return (
    <div className="ssa-panel">
      <div className="ssa-panel__head">
        <h2>Comments {comments ? `(${comments.length})` : ""}</h2>
      </div>
      <div className="ssa-panel__body ssa-stack">
        {user && profile ? (
          <form className="ssa-comment-form" onSubmit={submit}>
            <label className="ssa-sr-only" htmlFor="comment-body">
              Add a comment as {profile.name}
            </label>
            <textarea
              id="comment-body"
              className="ssa-textarea"
              rows={3}
              maxLength={MAX_LENGTH}
              placeholder={`Share your thoughts as ${profile.name}…`}
              value={body}
              onChange={(event) => setBody(event.target.value)}
            />
            <div className="ssa-comment-form__row">
              <span className="ssa-hint">
                {body.trim().length}/{MAX_LENGTH}
              </span>
              <button type="submit" className="ssa-btn ssa-btn--primary ssa-btn--sm" disabled={busy || body.trim().length === 0}>
                {busy ? "Posting…" : "Post comment"}
              </button>
            </div>
          </form>
        ) : (
          <p className="ssa-hint">
            <Link href="/login" style={{ color: "var(--ssa-orange)", fontWeight: 700 }}>
              Sign in
            </Link>{" "}
            to join the conversation.
          </p>
        )}

        {error ? (
          <EmptyState
            title="Comments unavailable"
            body={error}
            action={
              <button type="button" className="ssa-btn ssa-btn--secondary ssa-btn--sm" onClick={load}>
                Retry
              </button>
            }
          />
        ) : comments === null ? (
          <p className="ssa-hint">Loading comments…</p>
        ) : comments.length === 0 ? (
          <p className="ssa-hint">No comments yet. Be the first to start the thread.</p>
        ) : (
          <div className="ssa-comments">
            {comments.map((comment) => (
              <article key={comment.id} className="ssa-comment">
                <div className="ssa-comment__head">
                  <img src={avatarSrc(comment.avatar)} alt="" width={26} height={26} />
                  <strong>{comment.profileName}</strong>
                  <time dateTime={comment.createdAt}>{timeAgo(comment.createdAt)}</time>
                </div>
                <p className="ssa-comment__body">{comment.body}</p>
                {ownProfileIds.has(comment.profileId) ? (
                  <button type="button" className="ssa-comment__del" onClick={() => void remove(comment.id)}>
                    Delete
                  </button>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
