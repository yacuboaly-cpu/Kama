import { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownRight, Flag, Heart, MessageSquare, Send, Trash2 } from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { useApp } from '../contexts/AppContext';
import { INITIAL_DEMO_COMMENTS } from '../data/demoWorks';
import { auth, db, handleFirestoreError, OperationType, recordAuditLog } from '../lib/firebase';
import { generateSafeId, LIMITS, sanitizeText } from '../lib/validation';
import { ChapterComment } from '../types/platform';

const LOCAL_COMMENTS_KEY = 'koma_local_comments_v1';
const LOCAL_LIKES_KEY = 'koma_local_comment_likes_v1';

export function ChapterComments({ workId, chapterId }: { workId: string; chapterId: string }) {
  const { firestoreWorkIds, firebaseUser, userProfile, isAdmin, isModerator, navigate, t } = useApp();
  const isFirestoreBacked = firestoreWorkIds.has(workId);

  const [comments, setComments] = useState<ChapterComment[]>([]);
  const [likedIds, setLikedIds] = useState<Record<string, boolean>>({});
  const [newText, setNewText] = useState('');
  const [replyTo, setReplyTo] = useState<ChapterComment | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState('');
  const lastPostTimeRef = useRef<number>(0);

  useEffect(() => {
    let active = true;

    async function load() {
      if (isFirestoreBacked) {
        try {
          const cmtQ = query(
            collection(db, 'works', workId, 'chapters', chapterId, 'comments'),
            where('hidden', '==', false),
            orderBy('createdAt', 'asc'),
            limit(100),
          );
          const snap = await getDocs(cmtQ);
          const list: ChapterComment[] = [];
          snap.forEach((d) => list.push(d.data() as ChapterComment));
          if (active) setComments(list);

          const uid = auth.currentUser?.uid;
          if (uid && list.length > 0) {
            const likesState: Record<string, boolean> = {};
            await Promise.all(
              list.slice(0, 30).map(async (c) => {
                try {
                  const likeSnap = await getDoc(
                    doc(db, 'works', workId, 'chapters', chapterId, 'comments', c.id, 'likes', uid),
                  );
                  if (likeSnap.exists()) likesState[c.id] = true;
                } catch {
                  // Ignore
                }
              }),
            );
            if (active) setLikedIds(likesState);
          }
        } catch (err) {
          console.warn('Erro ao carregar comentários:', err);
        }
      } else {
        // Load demo + localStorage comments for unseeded demo chapters
        try {
          const stored = JSON.parse(localStorage.getItem(LOCAL_COMMENTS_KEY) || '{}') as Record<
            string,
            ChapterComment[]
          >;
          const key = `${workId}:${chapterId}`;
          const initial = INITIAL_DEMO_COMMENTS.filter(
            (c) => c.workId === workId && c.chapterId === chapterId,
          );
          const combined = [...initial, ...(stored[key] || [])];
          if (active) setComments(combined);

          const storedLikes = JSON.parse(localStorage.getItem(LOCAL_LIKES_KEY) || '{}');
          if (active) setLikedIds(storedLikes);
        } catch {
          if (active) setComments([]);
        }
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [workId, chapterId, isFirestoreBacked, firebaseUser]);

  const topLevel = useMemo(
    () => comments.filter((c) => !c.parentCommentId),
    [comments],
  );

  const repliesByParent = useMemo(() => {
    const map: Record<string, ChapterComment[]> = {};
    for (const c of comments) {
      if (c.parentCommentId) {
        if (!map[c.parentCommentId]) map[c.parentCommentId] = [];
        map[c.parentCommentId].push(c);
      }
    }
    return map;
  }, [comments]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');

    const clean = sanitizeText(newText, LIMITS.commentMax);
    if (!clean) return;

    // Anti-spam cooldown (8 seconds between comments)
    const now = Date.now();
    if (now - lastPostTimeRef.current < 8000) {
      setFeedback('Aguarde alguns segundos antes de enviar outro comentário.');
      return;
    }

    if (isFirestoreBacked && (!firebaseUser || !firebaseUser.emailVerified)) {
      setFeedback('Entre com uma conta verificada para comentar nesta obra.');
      return;
    }

    setSubmitting(true);
    const commentId = generateSafeId('cmt');
    const authorUid = firebaseUser?.uid || 'guest_reader';
    const authorName = sanitizeText(
      userProfile?.username || firebaseUser?.displayName || 'Leitor Convidado',
      60,
    );

    const newComment: ChapterComment = {
      id: commentId,
      workId,
      chapterId,
      userId: authorUid,
      username: authorName,
      userAvatar: userProfile?.avatarUrl || firebaseUser?.photoURL || '',
      content: clean,
      parentCommentId: replyTo ? replyTo.id : '',
      likesCount: 0,
      hidden: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    try {
      if (isFirestoreBacked && firebaseUser) {
        const cmtRef = doc(db, 'works', workId, 'chapters', chapterId, 'comments', commentId);
        await setDoc(cmtRef, {
          id: commentId,
          workId,
          chapterId,
          userId: firebaseUser.uid,
          username: authorName,
          userAvatar: (userProfile?.avatarUrl || firebaseUser.photoURL || '').slice(0, 500),
          content: clean,
          parentCommentId: replyTo ? replyTo.id : '',
          likesCount: 0,
          hidden: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const stored = JSON.parse(localStorage.getItem(LOCAL_COMMENTS_KEY) || '{}') as Record<
          string,
          ChapterComment[]
        >;
        const key = `${workId}:${chapterId}`;
        stored[key] = [...(stored[key] || []), newComment];
        localStorage.setItem(LOCAL_COMMENTS_KEY, JSON.stringify(stored));
      }

      lastPostTimeRef.current = now;
      setComments((prev) => [...prev, newComment]);
      setNewText('');
      setReplyTo(null);
    } catch (err) {
      if (isFirestoreBacked) {
        handleFirestoreError(
          err,
          OperationType.CREATE,
          `works/${workId}/chapters/${chapterId}/comments/${commentId}`,
        );
      }
      setFeedback('Não foi possível publicar o comentário.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleLike = async (cmt: ChapterComment) => {
    const alreadyLiked = Boolean(likedIds[cmt.id]);
    const nextLiked = !alreadyLiked;
    const nextLikesCount = Math.max(0, cmt.likesCount + (nextLiked ? 1 : -1));

    setLikedIds((prev) => ({ ...prev, [cmt.id]: nextLiked }));
    setComments((prev) =>
      prev.map((item) => (item.id === cmt.id ? { ...item, likesCount: nextLikesCount } : item)),
    );

    if (isFirestoreBacked) {
      const uid = auth.currentUser?.uid;
      if (!uid || !auth.currentUser?.emailVerified) {
        setFeedback('Entre com uma conta verificada para curtir comentários.');
        return;
      }
      const cmtRef = doc(db, 'works', workId, 'chapters', chapterId, 'comments', cmt.id);
      const likeRef = doc(db, 'works', workId, 'chapters', chapterId, 'comments', cmt.id, 'likes', uid);
      try {
        const batch = writeBatch(db);
        if (nextLiked) {
          batch.set(likeRef, { userId: uid, createdAt: serverTimestamp() });
        } else {
          batch.delete(likeRef);
        }
        batch.update(cmtRef, {
          likesCount: nextLikesCount,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, cmtRef.path);
      }
    } else {
      try {
        const storedLikes = JSON.parse(localStorage.getItem(LOCAL_LIKES_KEY) || '{}');
        storedLikes[cmt.id] = nextLiked;
        localStorage.setItem(LOCAL_LIKES_KEY, JSON.stringify(storedLikes));
      } catch {
        // Ignore
      }
    }
  };

  const handleReportComment = async (cmt: ChapterComment) => {
    if (!firebaseUser || !firebaseUser.emailVerified) {
      setFeedback('Entre com uma conta verificada para denunciar um comentário.');
      return;
    }
    const reportId = generateSafeId('rep');
    try {
      await setDoc(doc(db, 'reports', reportId), {
        id: reportId,
        reporterId: firebaseUser.uid,
        reporterName: (userProfile?.username || 'Leitor').slice(0, 60),
        targetType: 'comment',
        targetId: cmt.id,
        workId,
        reason: 'inappropriate',
        details: sanitizeText(`Comentário denunciado: "${cmt.content.slice(0, 140)}"`, 500),
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setFeedback('Comentário encaminhado para análise da moderação.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `reports/${reportId}`);
    }
  };

  const handleRemoveComment = async (cmt: ChapterComment) => {
    const isOwner = Boolean(firebaseUser && cmt.userId === firebaseUser.uid);
    if (!isAdmin && !isModerator && !isOwner) {
      setFeedback('Você não tem permissão para remover este comentário.');
      return;
    }

    try {
      if (isFirestoreBacked && firebaseUser) {
        await deleteDoc(doc(db, 'works', workId, 'chapters', chapterId, 'comments', cmt.id));
        if (isAdmin || isModerator) {
          await recordAuditLog({
            actorRole: userProfile?.role || (isAdmin ? 'admin' : 'moderator'),
            action: 'comment_removed',
            targetType: 'comment',
            targetId: cmt.id,
            workId,
            details: `Comentário removido (${cmt.username}) no capítulo ${chapterId}.`,
          });
        }
      } else {
        const stored = JSON.parse(localStorage.getItem(LOCAL_COMMENTS_KEY) || '{}') as Record<
          string,
          ChapterComment[]
        >;
        const key = `${workId}:${chapterId}`;
        if (stored[key]) {
          stored[key] = stored[key].filter(
            (item) => item.id !== cmt.id && item.parentCommentId !== cmt.id,
          );
          localStorage.setItem(LOCAL_COMMENTS_KEY, JSON.stringify(stored));
        }
      }

      setComments((prev) =>
        prev.filter((item) => item.id !== cmt.id && item.parentCommentId !== cmt.id),
      );
      setFeedback('Comentário removido.');
    } catch (err) {
      if (isFirestoreBacked) {
        handleFirestoreError(
          err,
          OperationType.DELETE,
          `works/${workId}/chapters/${chapterId}/comments/${cmt.id}`,
        );
      }
      setFeedback('Não foi possível remover o comentário.');
    }
  };

  return (
    <section className="max-w-3xl mx-auto px-4 py-10 space-y-6 border-t border-white/10">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-5 h-5 text-rose-500" />
          <h2 className="font-display text-xl font-bold text-white">
            {t.reader.commentsTitle} ({comments.length})
          </h2>
        </div>
        {!firebaseUser && (
          <button
            type="button"
            onClick={() => navigate('/entrar')}
            className="text-xs font-medium text-rose-400 hover:text-rose-300"
          >
            Entrar para sincronizar conta
          </button>
        )}
      </div>

      {/* Comment Form */}
      <form onSubmit={handleSubmit} className="space-y-3 bg-[#13151C] border border-white/10 rounded-xl p-4">
        {replyTo && (
          <div className="flex items-center justify-between text-xs text-zinc-400 bg-black/30 px-3 py-1.5 rounded-lg">
            <span>Respondendo a {replyTo.username}</span>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              className="text-rose-400 hover:text-rose-300 font-medium"
            >
              Cancelar
            </button>
          </div>
        )}
        <textarea
          rows={3}
          value={newText}
          onChange={(e) => setNewText(e.target.value)}
          maxLength={LIMITS.commentMax}
          placeholder={replyTo ? 'Escreva sua resposta...' : 'O que achou deste capítulo?'}
          className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-rose-500"
        />
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-zinc-500 tabular-nums">
            {newText.length}/{LIMITS.commentMax}
          </span>
          <button
            type="submit"
            disabled={submitting || !newText.trim()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors min-h-[38px]"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{t.reader.postComment}</span>
          </button>
        </div>
        {feedback && <p className="text-xs text-rose-400">{feedback}</p>}
      </form>

      {/* Comments List */}
      <div className="space-y-4">
        {topLevel.length === 0 ? (
          <p className="text-sm text-zinc-500 py-4">
            Nenhum comentário ainda. Seja o primeiro a compartilhar sua opinião!
          </p>
        ) : (
          topLevel.map((cmt) => {
            const replies = repliesByParent[cmt.id] || [];
            const liked = Boolean(likedIds[cmt.id]);
            return (
              <div key={cmt.id} className="bg-[#13151C] border border-white/8 rounded-xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="text-sm font-semibold text-white">{cmt.username}</div>
                    <p className="text-sm text-zinc-300 leading-relaxed break-words">{cmt.content}</p>
                  </div>
                </div>

                <div className="flex items-center gap-4 text-xs text-zinc-400">
                  <button
                    type="button"
                    onClick={() => handleToggleLike(cmt)}
                    className={`inline-flex items-center gap-1.5 transition-colors ${
                      liked ? 'text-rose-400 font-medium' : 'hover:text-white'
                    }`}
                  >
                    <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-rose-500 text-rose-500' : ''}`} />
                    <span className="tabular-nums">{cmt.likesCount}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setReplyTo(cmt)}
                    className="inline-flex items-center gap-1 hover:text-white transition-colors"
                  >
                    <CornerDownRight className="w-3.5 h-3.5" />
                    <span>{t.reader.reply}</span>
                  </button>

                  <div className="flex items-center gap-3 ml-auto">
                    {(isAdmin || isModerator || (firebaseUser && cmt.userId === firebaseUser.uid)) && (
                      <button
                        type="button"
                        onClick={() => handleRemoveComment(cmt)}
                        className="inline-flex items-center gap-1 text-red-400 hover:text-red-300 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remover</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleReportComment(cmt)}
                      className="inline-flex items-center gap-1 hover:text-rose-400 transition-colors"
                    >
                      <Flag className="w-3.5 h-3.5" />
                      <span>Denunciar</span>
                    </button>
                  </div>
                </div>

                {replies.length > 0 && (
                  <div className="mt-3 pl-4 border-l border-white/10 space-y-3">
                    {replies.map((rep) => {
                      const repLiked = Boolean(likedIds[rep.id]);
                      const canRemoveReply = Boolean(
                        isAdmin || isModerator || (firebaseUser && rep.userId === firebaseUser.uid),
                      );
                      return (
                        <div key={rep.id} className="space-y-1.5">
                          <div className="text-xs font-semibold text-zinc-200">{rep.username}</div>
                          <p className="text-sm text-zinc-300 leading-relaxed break-words">
                            {rep.content}
                          </p>
                          <div className="flex items-center gap-4 text-xs text-zinc-500">
                            <button
                              type="button"
                              onClick={() => handleToggleLike(rep)}
                              className={`inline-flex items-center gap-1 ${
                                repLiked ? 'text-rose-400' : 'hover:text-white'
                              }`}
                            >
                              <Heart
                                className={`w-3 h-3 ${repLiked ? 'fill-rose-500 text-rose-500' : ''}`}
                              />
                              <span className="tabular-nums">{rep.likesCount}</span>
                            </button>
                            {canRemoveReply && (
                              <button
                                type="button"
                                onClick={() => handleRemoveComment(rep)}
                                className="inline-flex items-center gap-1 text-red-400 hover:text-red-300"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Remover</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleReportComment(rep)}
                              className="hover:text-rose-400"
                            >
                              Denunciar
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
