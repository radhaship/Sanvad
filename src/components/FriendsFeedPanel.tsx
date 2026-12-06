import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ExternalLink,
  Heart,
  ImagePlus,
  Link2,
  Loader2,
  Lock,
  MessageCircle,
  Minimize2,
  Pencil,
  RefreshCw,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { Avatar } from './Avatar';
import {
  isSystemAdminEmail,
} from '../lib/compressorLink';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  formatChatListTime,
  formatFileSize,
  LIMITS,
} from '../lib/validation';
import {
  addFriendPostComment,
  createFriendPost,
  deleteFriendPost,
  deleteFriendPostComment,
  saveSystemCompressorUrl,
  syncFriendPostVisibility,
  toggleFriendPostLike,
  updateFriendPostCaption,
} from '../services/chatService';
import type {
  FriendPost,
  PostComment,
  PrivateUser,
  PublicUser,
} from '../types/chat';

interface FriendsFeedPanelProps {
  currentUser: PrivateUser;
  posts: FriendPost[];
  friendUids: string[];
  publicUsers: Record<string, PublicUser>;
  systemCompressorUrl: string;
  onOpenPhotoLightbox: (url: string, caption: string) => void;
  onOpenAddFriends: () => void;
}

const ALLOWED_IMAGE_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/avif',
]);

interface PostCommentsSectionProps {
  post: FriendPost;
  currentUser: PrivateUser;
  publicUsers: Record<string, PublicUser>;
  onOpenPhotoLightbox: (url: string, caption: string) => void;
}

const PostCommentsSection: React.FC<PostCommentsSectionProps> = ({
  post,
  currentUser,
  publicUsers,
  onOpenPhotoLightbox,
}) => {
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const path = `posts/${post.id}/comments`;
    const q = query(
      collection(db, 'posts', post.id, 'comments'),
      where('visibleToUids', 'array-contains', currentUser.uid)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as PostComment);
        list.sort(
          (a, b) =>
            (a.createdAt?.toMillis() ?? Date.now()) -
            (b.createdAt?.toMillis() ?? Date.now())
        );
        setComments(list);
        setLoading(false);
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
    return () => unsub();
  }, [post.id, currentUser.uid]);

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const trimmed = text.trim();
    if (!trimmed) return;
    setErr(null);
    setSubmitting(true);
    try {
      await addFriendPostComment({
        post,
        author: currentUser,
        text: trimmed,
      });
      setText('');
    } catch (error) {
      setErr(
        error instanceof Error ? error.message : 'Could not post comment.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 px-3.5 py-3 space-y-2.5">
      {loading ? (
        <div className="flex items-center gap-2 text-xs text-slate-500 py-1">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>Loading comments...</span>
        </div>
      ) : comments.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          No comments yet. Say something nice to your friend!
        </p>
      ) : (
        <div className="space-y-2 max-h-52 overflow-y-auto pr-0.5">
          {comments.map((comment) => {
            const profile = publicUsers[comment.authorId];
            const displayName =
              comment.authorId === currentUser.uid
                ? currentUser.displayName
                : profile?.displayName || comment.authorName;
            const avatarSrc =
              comment.authorId === currentUser.uid
                ? currentUser.photoUrl
                : profile?.photoUrl || comment.authorPhoto;
            const canDelete =
              comment.authorId === currentUser.uid ||
              post.authorId === currentUser.uid;
            return (
              <div
                key={comment.id}
                className="flex items-start justify-between gap-2 text-xs"
              >
                <div className="flex items-start gap-2 min-w-0">
                  <Avatar
                    src={avatarSrc}
                    name={displayName}
                    size="sm"
                    onClick={
                      avatarSrc ? () => onOpenPhotoLightbox(avatarSrc, displayName) : undefined
                    }
                  />
                  <div className="min-w-0">
                    <p className="text-slate-800 dark:text-slate-100 leading-snug break-words">
                      <span className="font-semibold mr-1.5">
                        {displayName}
                      </span>
                      {comment.text}
                    </p>
                    <p className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                      {formatChatListTime(comment.createdAt)}
                    </p>
                  </div>
                </div>
                {canDelete && (
                  <button
                    type="button"
                    onClick={() =>
                      void deleteFriendPostComment(post.id, comment.id)
                    }
                    className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 shrink-0 cursor-pointer"
                    title="Delete comment"
                    aria-label="Delete comment"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {err && (
        <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
          {err}
        </p>
      )}

      <form onSubmit={handleAddComment} className="flex items-center gap-2">
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={LIMITS.POST_COMMENT_MAX}
          placeholder="Add a comment..."
          className="flex-1 min-w-0 min-h-[40px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
        />
        <button
          type="submit"
          disabled={submitting || !text.trim()}
          className="min-w-[44px] min-h-[40px] px-3 rounded-xl sanvad-accent-bg disabled:opacity-50 text-xs font-semibold flex items-center justify-center cursor-pointer"
          aria-label="Post comment"
        >
          {submitting ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Send className="w-4 h-4" />
          )}
        </button>
      </form>
    </div>
  );
};

export const FriendsFeedPanel: React.FC<FriendsFeedPanelProps> = ({
  currentUser,
  posts,
  friendUids,
  publicUsers,
  systemCompressorUrl,
  onOpenPhotoLightbox,
  onOpenAddFriends,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [selectedImageData, setSelectedImageData] = useState<string>('');
  const [selectedImageBytes, setSelectedImageBytes] = useState<number>(0);
  const [selectedFileName, setSelectedFileName] = useState<string>('');
  const [caption, setCaption] = useState('');
  const [posting, setPosting] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [feedNotice, setFeedNotice] = useState<string | null>(null);

  // Global admin-managed Photo Compressor URL (built-in for all Sanvad users)
  const isAdmin = isSystemAdminEmail(currentUser.email);
  const [editingLink, setEditingLink] = useState(false);
  const [linkDraft, setLinkDraft] = useState(systemCompressorUrl);
  const [savingLink, setSavingLink] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  useEffect(() => {
    if (!editingLink) {
      setLinkDraft(systemCompressorUrl);
    }
  }, [systemCompressorUrl, editingLink]);

  // Post interaction state
  const [expandedComments, setExpandedComments] = useState<
    Record<string, boolean>
  >({});
  const [confirmDeletePostId, setConfirmDeletePostId] = useState<string | null>(
    null
  );
  const [editingCaptionPostId, setEditingCaptionPostId] = useState<
    string | null
  >(null);
  const [editingCaptionText, setEditingCaptionText] = useState('');
  const [busyPostId, setBusyPostId] = useState<string | null>(null);

  const visibleFriendsCount = useMemo(
    () =>
      friendUids.filter((u) => u && u !== currentUser.uid).slice(
        0,
        LIMITS.POST_VISIBLE_MAX - 1
      ).length,
    [friendUids, currentUser.uid]
  );

  const handleSaveCompressorLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || savingLink) return;
    setLinkError(null);
    setSavingLink(true);
    try {
      const saved = await saveSystemCompressorUrl(currentUser.uid, linkDraft);
      setLinkDraft(saved);
      setEditingLink(false);
      setFeedNotice(
        saved
          ? 'Photo Compressor link saved for all Sanvad users!'
          : 'Photo Compressor system link cleared.'
      );
    } catch (err) {
      setLinkError(
        err instanceof Error ? err.message : 'Invalid compressor URL.'
      );
    } finally {
      setSavingLink(false);
    }
  };

  const handleSelectPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setComposerError(null);
    setFeedNotice(null);

    if (!ALLOWED_IMAGE_MIME.has(file.type.toLowerCase())) {
      setSelectedImageData('');
      setSelectedImageBytes(0);
      setSelectedFileName('');
      setComposerError(
        'Please pick a valid photo (JPG, PNG, WEBP, GIF, or AVIF).'
      );
      return;
    }

    if (file.size > LIMITS.POST_IMAGE_MAX_BYTES) {
      setSelectedImageData('');
      setSelectedImageBytes(0);
      setSelectedFileName('');
      setComposerError(
        `Photo is ${formatFileSize(file.size)}, which is above the 300 KB limit. Compress it using the Photo Compressor button below and re-upload.`
      );
      return;
    }

    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () =>
          reject(new Error('Could not read the selected photo.'));
        reader.readAsDataURL(file);
      });

      if (dataUrl.length > LIMITS.POST_IMAGE_MAX_CHARS) {
        setComposerError(
          'Encoded photo exceeded the 300 KB upload budget. Please compress it slightly more.'
        );
        return;
      }

      setSelectedImageData(dataUrl);
      setSelectedImageBytes(file.size);
      setSelectedFileName(file.name);
    } catch (err) {
      setComposerError(
        err instanceof Error ? err.message : 'Could not load image.'
      );
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (posting || !selectedImageData) return;
    setComposerError(null);
    setPosting(true);
    try {
      await createFriendPost({
        author: currentUser,
        imageData: selectedImageData,
        imageSizeBytes: selectedImageBytes,
        caption,
        friendUids,
      });
      setSelectedImageData('');
      setSelectedImageBytes(0);
      setSelectedFileName('');
      setCaption('');
      setComposerOpen(false);
      setFeedNotice(
        visibleFriendsCount > 0
          ? `Photo shared with your ${visibleFriendsCount} friend${visibleFriendsCount === 1 ? '' : 's'}.`
          : 'Photo posted! Add friends anytime and tap Sync on your post so they can see it.'
      );
    } catch (err) {
      setComposerError(
        err instanceof Error ? err.message : 'Could not publish photo post.'
      );
    } finally {
      setPosting(false);
    }
  };

  const handleToggleLike = async (post: FriendPost) => {
    if (busyPostId === post.id) return;
    setBusyPostId(post.id);
    try {
      await toggleFriendPostLike(post, currentUser.uid);
    } catch (err) {
      setFeedNotice(err instanceof Error ? err.message : 'Could not update like.');
    } finally {
      setBusyPostId(null);
    }
  };

  const handleSyncFriends = async (post: FriendPost) => {
    if (busyPostId === post.id) return;
    setBusyPostId(post.id);
    try {
      await syncFriendPostVisibility(post, currentUser.uid, friendUids);
      setFeedNotice('Updated post visibility with your current friend list.');
    } catch (err) {
      setFeedNotice(
        err instanceof Error ? err.message : 'Could not sync friend list.'
      );
    } finally {
      setBusyPostId(null);
    }
  };

  const handleSaveCaption = async (postId: string) => {
    if (busyPostId === postId) return;
    setBusyPostId(postId);
    try {
      await updateFriendPostCaption(postId, editingCaptionText);
      setEditingCaptionPostId(null);
      setEditingCaptionText('');
    } catch (err) {
      setFeedNotice(
        err instanceof Error ? err.message : 'Could not update caption.'
      );
    } finally {
      setBusyPostId(null);
    }
  };

  const handleDeletePost = async (postId: string) => {
    if (busyPostId === postId) return;
    setBusyPostId(postId);
    try {
      await deleteFriendPost(postId, currentUser.uid);
      setConfirmDeletePostId(null);
    } catch (err) {
      setFeedNotice(
        err instanceof Error ? err.message : 'Could not delete post.'
      );
    } finally {
      setBusyPostId(null);
    }
  };

  return (
    <div className="p-3.5 space-y-4">
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-teal-500/15 to-sky-500/15 dark:from-teal-500/20 dark:to-sky-500/20 border border-teal-500/25 flex items-center justify-center shrink-0">
            <Camera className="w-4 h-4 sanvad-accent-text" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
              Friends Feed
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Friends only · Max 300 KB/photo
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setComposerOpen((open) => !open);
            setComposerError(null);
          }}
          className="min-h-[44px] sm:min-h-[38px] px-3.5 rounded-2xl sanvad-accent-bg text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
        >
          {composerOpen ? (
            <>
              <X className="w-4 h-4" />
              <span>Close</span>
            </>
          ) : (
            <>
              <ImagePlus className="w-4 h-4" />
              <span>New Post</span>
            </>
          )}
        </button>
      </div>

      {/* Built-in System Photo Compressor Tool (Visible to all users once admin configures it) */}
      {(systemCompressorUrl || isAdmin) && (
        <div className="relative overflow-hidden rounded-3xl border border-slate-200/90 dark:border-slate-700/80 bg-white/95 dark:bg-slate-900/95 shadow-sm p-3.5 space-y-2.5">
          <div className="absolute inset-x-0 top-0 h-0.5 sanvad-top-ribbon" />
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-teal-500/15 to-emerald-500/15 dark:from-teal-500/25 dark:to-emerald-500/20 border border-teal-500/20 sanvad-accent-text flex items-center justify-center shrink-0">
                <Minimize2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="font-display text-xs font-bold text-slate-900 dark:text-white truncate">
                  Photo Compressor
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  Shrink large photos under 300 KB before posting
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {systemCompressorUrl ? (
                <>
                  <a
                    href={systemCompressorUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[40px] px-3.5 rounded-xl sanvad-accent-bg text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <span>Compress Photo</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setLinkDraft(systemCompressorUrl);
                        setEditingLink((v) => !v);
                        setLinkError(null);
                      }}
                      className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      title="Edit global compressor link for all Sanvad users"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </>
              ) : (
                isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingLink((v) => !v);
                      setLinkError(null);
                    }}
                    className="min-h-[40px] px-3 rounded-xl border border-teal-600/40 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-teal-100/70 dark:hover:bg-teal-900/40 cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Set Global Link</span>
                  </button>
                )
              )}
            </div>
          </div>

          {isAdmin && editingLink && (
            <form
              onSubmit={handleSaveCompressorLink}
              className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2"
            >
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Admin setting: set once to enable for all Sanvad users
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={linkDraft}
                  onChange={(e) => setLinkDraft(e.target.value)}
                  placeholder="https://your-compressor-app.netlify.app"
                  className="flex-1 min-w-0 min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                />
                <button
                  type="submit"
                  disabled={savingLink}
                  className="min-h-[40px] px-3 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  {savingLink ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>Save</span>
                </button>
              </div>
              {linkError && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                  {linkError}
                </p>
              )}
            </form>
          )}
        </div>
      )}

      {feedNotice && (
        <div className="rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800/70 px-3 py-2 flex items-center justify-between gap-2 text-xs text-teal-900 dark:text-teal-200">
          <span>{feedNotice}</span>
          <button
            type="button"
            onClick={() => setFeedNotice(null)}
            className="text-teal-700 dark:text-teal-300 font-semibold shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Collapsible New Photo Post Composer */}
      {composerOpen && (
        <form
          onSubmit={handlePublish}
          className="rounded-3xl border border-slate-200/90 dark:border-slate-700/80 bg-white/95 dark:bg-slate-900/95 shadow-sm p-4 space-y-3"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
            className="hidden"
            onChange={handleSelectPhoto}
          />

          {!selectedImageData ? (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-7 px-4 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-teal-500 dark:hover:border-teal-400 bg-slate-50/80 dark:bg-slate-800/40 flex flex-col items-center justify-center gap-2.5 text-center transition-colors cursor-pointer"
            >
              <div className="w-11 h-11 rounded-2xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/70 dark:border-teal-800/60 flex items-center justify-center">
                <ImagePlus className="w-5 h-5 sanvad-accent-text" />
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  Choose a photo from your device
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  JPG, PNG, WEBP, GIF, AVIF · Strictly max 300 KB
                </p>
              </div>
            </button>
          ) : (
            <div className="space-y-2">
              <div className="relative rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                <img
                  src={selectedImageData}
                  alt="Selected post preview"
                  className="w-full max-h-72 object-cover"
                  referrerPolicy="no-referrer"
                />
                <button
                  type="button"
                  onClick={() => {
                    setSelectedImageData('');
                    setSelectedImageBytes(0);
                    setSelectedFileName('');
                  }}
                  className="absolute top-2 right-2 min-w-[36px] min-h-[36px] rounded-xl bg-slate-900/75 text-white flex items-center justify-center hover:bg-slate-900 cursor-pointer"
                  aria-label="Remove selected photo"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                <span className="truncate max-w-[180px]">
                  {selectedFileName}
                </span>
                <span className="font-semibold text-teal-700 dark:text-teal-400">
                  {formatFileSize(selectedImageBytes)} / 300.0 KB
                </span>
              </div>
            </div>
          )}

          {composerError && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 px-3 py-2.5 space-y-2"
            >
              <p className="text-xs text-rose-700 dark:text-rose-300 font-medium">
                {composerError}
              </p>
              {systemCompressorUrl ? (
                <a
                  href={systemCompressorUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-800 dark:text-rose-200 underline"
                >
                  <span>Open Photo Compressor now</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ) : (
                isAdmin && (
                  <button
                    type="button"
                    onClick={() => setEditingLink(true)}
                    className="text-xs font-semibold text-rose-800 dark:text-rose-200 underline cursor-pointer"
                  >
                    Set global Photo Compressor link above
                  </button>
                )
              )}
            </div>
          )}

          <div>
            <textarea
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              maxLength={LIMITS.POST_CAPTION_MAX}
              rows={2}
              placeholder="Write a caption for your friends..."
              className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30 resize-none"
            />
            <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <Lock className="w-3 h-3 text-teal-700 dark:text-teal-400" />
                Visible to you + {visibleFriendsCount} friend
                {visibleFriendsCount === 1 ? '' : 's'}
              </span>
              <span className="tabular-nums">
                {caption.length}/{LIMITS.POST_CAPTION_MAX}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {selectedImageData && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[44px] sm:min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Change Photo
              </button>
            )}
            <button
              type="submit"
              disabled={posting || !selectedImageData}
              className="flex-1 min-h-[44px] sm:min-h-[40px] px-4 rounded-2xl sanvad-accent-bg disabled:opacity-50 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {posting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Publishing...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>Share with Friends</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {/* Feed List */}
      {posts.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/90 dark:border-slate-700/80 bg-white/95 dark:bg-slate-900/95 shadow-sm px-5 py-10 text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 flex items-center justify-center">
            <Camera className="w-6 h-6 sanvad-accent-text" />
          </div>
          <div className="space-y-1">
            <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
              No friend photos yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Share a photo moment under 300 KB. Only people in your Sanvad
              friend list can see your posts.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setComposerOpen(true)}
              className="min-h-[42px] px-4 rounded-2xl sanvad-accent-bg text-xs font-semibold cursor-pointer"
            >
              Post a Photo
            </button>
            {visibleFriendsCount === 0 && (
              <button
                type="button"
                onClick={onOpenAddFriends}
                className="min-h-[42px] px-4 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Add Friends
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {posts.map((post) => {
            const isAuthor = post.authorId === currentUser.uid;
            const authorProfile = publicUsers[post.authorId];
            const authorName = isAuthor
              ? currentUser.displayName
              : authorProfile?.displayName || post.authorName;
            const authorPhoto = isAuthor
              ? currentUser.photoUrl
              : authorProfile?.photoUrl || post.authorPhoto;
            const likes = post.likes || [];
            const likedByMe = likes.includes(currentUser.uid);
            const commentsOpen = Boolean(expandedComments[post.id]);
            const friendAudienceCount = Math.max(
              0,
              (post.visibleToUids?.length || 1) - 1
            );

            return (
              <article
                key={post.id}
                className="rounded-3xl border border-slate-200/90 dark:border-slate-700/80 bg-white/95 dark:bg-slate-900/95 shadow-sm hover:shadow-md transition-shadow overflow-hidden"
              >
                {/* Author Header */}
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar
                      src={authorPhoto}
                      name={authorName}
                      size="sm"
                      onClick={
                        authorPhoto ? () => onOpenPhotoLightbox(authorPhoto, authorName) : undefined
                      }
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {authorName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                        @{post.authorHandle} · {formatChatListTime(post.createdAt)} ·{' '}
                        {formatFileSize(post.imageSizeBytes)}
                      </p>
                    </div>
                  </div>

                  {isAuthor && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={busyPostId === post.id}
                        onClick={() => void handleSyncFriends(post)}
                        className="min-w-[34px] min-h-[34px] rounded-xl text-slate-500 hover:text-teal-700 dark:hover:text-teal-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                        title="Sync visibility with current friend list"
                        aria-label="Sync visibility with current friend list"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCaptionPostId(
                            editingCaptionPostId === post.id ? null : post.id
                          );
                          setEditingCaptionText(post.caption || '');
                        }}
                        className="min-w-[34px] min-h-[34px] rounded-xl text-slate-500 hover:text-teal-700 dark:hover:text-teal-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                        title="Edit caption"
                        aria-label="Edit caption"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {confirmDeletePostId === post.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={busyPostId === post.id}
                            onClick={() => void handleDeletePost(post.id)}
                            className="min-h-[30px] px-2 rounded-lg bg-rose-600 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePostId(null)}
                            className="min-h-[30px] px-2 rounded-lg text-[11px] text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeletePostId(post.id)}
                          className="min-w-[34px] min-h-[34px] rounded-xl text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center cursor-pointer"
                          title="Delete post"
                          aria-label="Delete post"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Photo */}
                <div className="px-3">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenPhotoLightbox(
                        post.imageData,
                        post.caption || `${authorName}'s photo`
                      )
                    }
                    className="group/photo relative block w-full rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-950 ring-1 ring-slate-200/70 dark:ring-slate-800 cursor-pointer"
                  >
                    <img
                      src={post.imageData}
                      alt={post.caption || `Photo by ${authorName}`}
                      className="w-full max-h-[380px] object-cover transition-transform duration-300 group-hover/photo:scale-[1.015]"
                      referrerPolicy="no-referrer"
                    />
                  </button>
                </div>

                {/* Actions + Caption */}
                <div className="px-3.5 py-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        disabled={busyPostId === post.id}
                        onClick={() => void handleToggleLike(post)}
                        className={`min-h-[40px] px-2 -ml-2 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          likedByMe
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400'
                        }`}
                        aria-label={likedByMe ? 'Unlike photo' : 'Like photo'}
                      >
                        <Heart
                          className={`w-4 h-4 ${
                            likedByMe ? 'fill-current' : ''
                          }`}
                        />
                        <span className="tabular-nums">{likes.length}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedComments((prev) => ({
                            ...prev,
                            [post.id]: !prev[post.id],
                          }))
                        }
                        className={`min-h-[40px] px-2 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          commentsOpen
                            ? 'text-teal-700 dark:text-teal-400'
                            : 'text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400'
                        }`}
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>Comments</span>
                      </button>
                    </div>

                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 tabular-nums">
                      <Users className="w-3 h-3" />
                      <span>
                        {friendAudienceCount}{' '}
                        {friendAudienceCount === 1 ? 'friend' : 'friends'}
                      </span>
                    </span>
                  </div>

                  {editingCaptionPostId === post.id ? (
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={editingCaptionText}
                        onChange={(e) => setEditingCaptionText(e.target.value)}
                        maxLength={LIMITS.POST_CAPTION_MAX}
                        placeholder="Update caption..."
                        className="flex-1 min-w-0 min-h-[38px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={busyPostId === post.id}
                        onClick={() => void handleSaveCaption(post.id)}
                        className="min-h-[38px] px-3 rounded-xl bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    post.caption && (
                      <p className="text-xs text-slate-800 dark:text-slate-100 leading-relaxed break-words">
                        <span className="font-bold mr-1.5">{authorName}</span>
                        {post.caption}
                      </p>
                    )
                  )}
                </div>

                {commentsOpen && (
                  <PostCommentsSection
                    post={post}
                    currentUser={currentUser}
                    publicUsers={publicUsers}
                    onOpenPhotoLightbox={onOpenPhotoLightbox}
                  />
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
