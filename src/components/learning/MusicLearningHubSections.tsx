'use client';

import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  ExternalLink,
  GraduationCap,
  Loader2,
  PlayCircle,
  Search,
  Trash2,
  Youtube,
  AlertCircle,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { saveUserProfile } from '@/lib/firestore-service';
import type { LearningBookmark } from '@/types';
import type { LearningVideoItem } from '@/app/api/learning/videos/route';
import type { VerifiedMusicCourse } from '@/app/api/learning/courses/route';
import { YouTubeLessonPlayer } from './YouTubeLessonPlayer';

const STARTER_LEARNING_TOPICS = [
  'Learn guitar from the beginning',
  'Understand Indian classical music',
  'Learn harmonium basics',
  'Understand major and minor scales',
  'Learn music theory',
  'Study rhythm and timing',
  'Learn songwriting and composition',
  'Understand sound engineering',
  'Learn ear training',
  'Explore musicology courses',
];

const COURSE_CATEGORIES = [
  'Any',
  'Music theory',
  'Musicology',
  'Indian classical music',
  'Western classical music',
  'Singing & vocal training',
  'Instrument learning',
  'Composition & songwriting',
  'Music production',
  'Audio engineering',
  'Sound design',
  'Music technology',
];

const LOCAL_BOOKMARKS_KEY = 'sonicforge_learning_bookmarks';
const LOCAL_EXPLORED_KEY = 'sonicforge_learning_explored';

export function MusicLearningHubSections() {
  const { user, profile, refreshProfile } = useAuth();
  const uid = user ? user.uid : 'guest';

  // Search & Video Guide State
  const [query, setQuery] = useState('Understand Indian classical music');
  const [difficulty, setDifficulty] = useState('Any');
  const [videoLang, setVideoLang] = useState('Any');
  const [loadingVideos, setLoadingVideos] = useState(false);
  const [videoApiConfigured, setVideoApiConfigured] = useState(true);
  const [videos, setVideos] = useState<LearningVideoItem[]>([]);
  const [fallbackSearchUrl, setFallbackSearchUrl] = useState<string>('');
  const [videoNotice, setVideoNotice] = useState<string | null>(null);
  const [activeVideo, setActiveVideo] = useState<LearningVideoItem | null>(null);

  // Course Explorer State
  const [courseQuery, setCourseQuery] = useState('');
  const [courseCategory, setCourseCategory] = useState('Any');
  const [courseDelivery, setCourseDelivery] = useState('Any');
  const [loadingCourses, setLoadingCourses] = useState(false);
  const [courses, setCourses] = useState<VerifiedMusicCourse[]>([]);
  const [courseNotice, setCourseNotice] = useState<string>('');
  const [geminiGuidance, setGeminiGuidance] = useState<{
    overview: string;
    studyTips: string[];
    suggestedKeywords: string[];
    modelUsed?: string;
  } | null>(null);
  const [externalLinks, setExternalLinks] = useState<Array<{ label: string; url: string }>>([]);

  // Progress & Bookmarks State
  const [bookmarks, setBookmarks] = useState<LearningBookmark[]>([]);
  const [exploredTopics, setExploredTopics] = useState<string[]>([]);

  // Hydrate bookmarks & explored topics from profile or localStorage
  useEffect(() => {
    if (profile?.preferences?.learningBookmarks) {
      setBookmarks(profile.preferences.learningBookmarks);
    } else if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem(`${LOCAL_BOOKMARKS_KEY}_${uid}`);
        if (raw) setBookmarks(JSON.parse(raw));
      } catch {
        // ignore
      }
    }

    if (profile?.preferences?.exploredTopics) {
      setExploredTopics(profile.preferences.exploredTopics);
    } else if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem(`${LOCAL_EXPLORED_KEY}_${uid}`);
        if (raw) setExploredTopics(JSON.parse(raw));
      } catch {
        // ignore
      }
    }
  }, [profile, uid]);

  const persistProgress = async (nextBookmarks: LearningBookmark[], nextTopics: string[]) => {
    setBookmarks(nextBookmarks);
    setExploredTopics(nextTopics);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(`${LOCAL_BOOKMARKS_KEY}_${uid}`, JSON.stringify(nextBookmarks));
        window.localStorage.setItem(`${LOCAL_EXPLORED_KEY}_${uid}`, JSON.stringify(nextTopics));
      } catch {
        // ignore
      }
    }
    if (profile) {
      await saveUserProfile({
        ...profile,
        preferences: {
          ...profile.preferences,
          learningBookmarks: nextBookmarks,
          exploredTopics: nextTopics,
        },
      }).catch(() => {});
      refreshProfile().catch(() => {});
    }
  };

  const toggleBookmark = async (item: Omit<LearningBookmark, 'savedAt'>) => {
    const exists = bookmarks.some((b) => b.id === item.id);
    const next = exists
      ? bookmarks.filter((b) => b.id !== item.id)
      : [{ ...item, savedAt: Date.now() }, ...bookmarks].slice(0, 40);
    await persistProgress(next, exploredTopics);
  };

  const markTopicExplored = async (topic: string) => {
    const clean = topic.trim();
    if (!clean || exploredTopics.includes(clean)) return;
    const next = [clean, ...exploredTopics].slice(0, 30);
    await persistProgress(bookmarks, next);
  };

  const handleSearchVideos = async (overrideQuery?: string) => {
    const q = (overrideQuery !== undefined ? overrideQuery : query).trim();
    if (!q) return;

    setLoadingVideos(true);
    setVideoNotice(null);
    setActiveVideo(null);
    markTopicExplored(q);

    try {
      const res = await fetch('/api/learning/videos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: q,
          difficulty,
          language: videoLang,
        }),
      });
      const data = await res.json();
      setVideoApiConfigured(Boolean(data.apiConfigured));
      setFallbackSearchUrl(data.fallbackSearchUrl || '');
      if (data.notice) setVideoNotice(data.notice);
      if (data.error) setVideoNotice(data.error);
      setVideos(Array.isArray(data.videos) ? data.videos : []);
    } catch {
      setVideoNotice('Unable to reach YouTube learning search endpoint.');
    } finally {
      setLoadingVideos(false);
    }
  };

  const handleSearchCourses = async (overrideCategory?: string) => {
    const cat = overrideCategory !== undefined ? overrideCategory : courseCategory;
    setLoadingCourses(true);
    try {
      const res = await fetch('/api/learning/courses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: courseQuery.trim(),
          category: cat,
          delivery: courseDelivery,
        }),
      });
      const data = await res.json();
      setCourses(Array.isArray(data.courses) ? data.courses : []);
      setCourseNotice(data.directoryScopeNotice || '');
      setGeminiGuidance(data.geminiGuidance || null);
      setExternalLinks(Array.isArray(data.externalDirectoryLinks) ? data.externalDirectoryLinks : []);
    } finally {
      setLoadingCourses(false);
    }
  };

  useEffect(() => {
    handleSearchCourses();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-8 pt-4">
      {/* Section A & B: Learning Intent Search + YouTube Learning Resources */}
      <div className="p-6 rounded-3xl bg-white dark:bg-midnight-900 border border-slate-200 dark:border-white/10 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Youtube className="w-5 h-5 text-rose-500" />
              Music Learning Search &amp; YouTube Video Guides
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Powered by official YouTube Data API v3 when configured server-side; respects creator embed restrictions.
            </p>
          </div>
        </div>

        <div className="flex flex-col md:flex-row gap-2.5">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSearchVideos();
            }}
            placeholder="e.g. Learn guitar from the beginning, Understand major and minor scales..."
            className="flex-1 px-4 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
          />
          <select
            aria-label="Difficulty filter"
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value)}
            className="px-3 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-white/10 text-xs"
          >
            <option value="Any">Any Level</option>
            <option value="Beginner">Beginner</option>
            <option value="Intermediate">Intermediate</option>
            <option value="Advanced">Advanced</option>
          </select>
          <select
            aria-label="Video language filter"
            value={videoLang}
            onChange={(e) => setVideoLang(e.target.value)}
            className="px-3 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-white/10 text-xs"
          >
            <option value="Any">Any Language</option>
            <option value="English">English</option>
            <option value="Hindi">Hindi</option>
            <option value="Bengali">Bengali</option>
          </select>
          <button
            type="button"
            disabled={loadingVideos}
            onClick={() => handleSearchVideos()}
            className="px-5 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {loadingVideos ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            <span>Search Lessons</span>
          </button>
        </div>

        {/* Guided Starter Queries */}
        <div className="flex flex-wrap gap-1.5">
          {STARTER_LEARNING_TOPICS.map((topic) => (
            <button
              key={topic}
              type="button"
              onClick={() => {
                setQuery(topic);
                handleSearchVideos(topic);
              }}
              className="px-2.5 py-1 rounded-xl text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-rose-500/15 hover:text-rose-600 dark:hover:text-rose-300 border border-slate-200 dark:border-white/5 transition-colors"
            >
              {topic}
            </button>
          ))}
        </div>

        {videoNotice && (
          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
              <span>{videoNotice}</span>
            </div>
            {fallbackSearchUrl && (
              <a
                href={fallbackSearchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-xl bg-rose-600 text-white font-bold inline-flex items-center gap-1.5 shrink-0"
              >
                <span>Open Official YouTube Search</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        )}

        {activeVideo && (
          <YouTubeLessonPlayer
            videoId={activeVideo.videoId}
            title={activeVideo.title}
            watchUrl={activeVideo.watchUrl}
            onClose={() => setActiveVideo(null)}
          />
        )}

        {videos.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {videos.map((v) => {
              const saved = bookmarks.some((b) => b.id === `yt:${v.videoId}`);
              return (
                <div
                  key={v.videoId}
                  className="rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-white/10 overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    {v.thumbnailUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={v.thumbnailUrl} alt={v.title} className="w-full h-36 object-cover" />
                    )}
                    <div className="p-3 space-y-1">
                      <h3 className="text-xs font-extrabold line-clamp-2">{v.title}</h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {v.channelTitle}
                      </p>
                      <div className="flex flex-wrap gap-1 text-[10px] text-slate-400">
                        {v.duration && <span>{v.duration}</span>}
                        {v.language && <span>• {v.language}</span>}
                        <span>• {v.embeddable ? 'Embeddable' : 'External only'}</span>
                      </div>
                    </div>
                  </div>

                  <div className="p-3 pt-0 flex items-center justify-between gap-2">
                    {v.embeddable ? (
                      <button
                        type="button"
                        onClick={() => setActiveVideo(v)}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <PlayCircle className="w-3.5 h-3.5" />
                        <span>Play Here</span>
                      </button>
                    ) : (
                      <a
                        href={v.watchUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <span>Watch on YouTube</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        toggleBookmark({
                          id: `yt:${v.videoId}`,
                          kind: 'video',
                          title: v.title,
                          url: v.watchUrl,
                          provider: v.channelTitle,
                        })
                      }
                      className="p-1.5 rounded-lg bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                      title={saved ? 'Remove bookmark' : 'Bookmark lesson'}
                    >
                      {saved ? (
                        <BookmarkCheck className="w-4 h-4 text-emerald-500" />
                      ) : (
                        <Bookmark className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {videoApiConfigured && !loadingVideos && videos.length === 0 && !videoNotice && fallbackSearchUrl && (
          <p className="text-xs text-slate-500">
            Search above to browse music tutorials, or open{' '}
            <a href={fallbackSearchUrl} target="_blank" rel="noopener noreferrer" className="underline text-rose-500">
              YouTube Search
            </a>
            .
          </p>
        )}
      </div>

      {/* Section C: Music & Musicology Course Explorer */}
      <div className="p-6 rounded-3xl bg-white dark:bg-midnight-900 border border-slate-200 dark:border-white/10 shadow-sm space-y-5">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <GraduationCap className="w-5 h-5 text-indigo-500" />
            Music &amp; Musicology Course Explorer
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Explore verified music schools, university open courseware, and structured programmes. Fees never fabricated.
          </p>
        </div>

        <div className="flex flex-col md:flex-row gap-2.5">
          <input
            type="text"
            value={courseQuery}
            onChange={(e) => setCourseQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSearchCourses();
            }}
            placeholder="Filter courses (e.g. SWAYAM, Berklee, theory, vocal, sound design)..."
            className="flex-1 px-4 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-white/10 text-xs"
          />
          <select
            aria-label="Course discipline"
            value={courseCategory}
            onChange={(e) => {
              setCourseCategory(e.target.value);
              handleSearchCourses(e.target.value);
            }}
            className="px-3 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-white/10 text-xs"
          >
            {COURSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            aria-label="Delivery format"
            value={courseDelivery}
            onChange={(e) => setCourseDelivery(e.target.value)}
            className="px-3 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-white/10 text-xs"
          >
            <option value="Any">Any Delivery</option>
            <option value="Online">Online</option>
            <option value="Offline">Offline</option>
            <option value="Hybrid">Hybrid</option>
          </select>
          <button
            type="button"
            disabled={loadingCourses}
            onClick={() => handleSearchCourses()}
            className="px-5 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold"
          >
            Filter Courses
          </button>
        </div>

        {courseNotice && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950/60 p-3 rounded-xl border border-slate-200 dark:border-white/5">
            {courseNotice}
          </p>
        )}

        {geminiGuidance && (
          <div className="p-4 rounded-2xl bg-indigo-500/10 border border-indigo-500/25 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-extrabold text-indigo-700 dark:text-indigo-300">
                Gemini Course Discovery Guide
              </span>
              {geminiGuidance.modelUsed && (
                <span className="text-[10px] font-mono text-indigo-600/80 dark:text-indigo-300/80">
                  {geminiGuidance.modelUsed}
                </span>
              )}
            </div>
            <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
              {geminiGuidance.overview}
            </p>
            {geminiGuidance.studyTips.length > 0 && (
              <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                {geminiGuidance.studyTips.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            )}
            {geminiGuidance.suggestedKeywords.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[10px] font-bold text-slate-500">Suggested searches:</span>
                {geminiGuidance.suggestedKeywords.map((kw) => (
                  <button
                    key={kw}
                    type="button"
                    onClick={() => {
                      setCourseQuery(kw);
                    }}
                    className="px-2 py-0.5 rounded-lg bg-white/70 dark:bg-slate-900 border border-indigo-500/20 text-[10px] font-semibold hover:border-indigo-400"
                  >
                    {kw}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {courses.map((course) => {
            const saved = bookmarks.some((b) => b.id === `course:${course.id}`);
            return (
              <div
                key={course.id}
                className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-white/10 space-y-2.5 flex flex-col justify-between"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {course.title}
                    </h3>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 shrink-0">
                      {course.delivery}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {course.institution} • {course.country}
                  </p>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
                    <p>
                      <strong>Duration:</strong> {course.duration}
                    </p>
                    <p>
                      <strong>Eligibility:</strong> {course.eligibility}
                    </p>
                    <p>
                      <strong>Fees:</strong> {course.fees}
                    </p>
                    <p>
                      <strong>Last checked:</strong> {course.lastChecked}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-white/5">
                  <a
                    href={course.officialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-bold text-indigo-600 dark:text-indigo-300 inline-flex items-center gap-1 hover:underline"
                  >
                    <span>Official Programme Portal</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>

                  <button
                    type="button"
                    onClick={() =>
                      toggleBookmark({
                        id: `course:${course.id}`,
                        kind: 'course',
                        title: course.title,
                        url: course.officialUrl,
                        provider: course.institution,
                      })
                    }
                    className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 inline-flex items-center gap-1"
                  >
                    {saved ? (
                      <>
                        <BookmarkCheck className="w-3.5 h-3.5 text-emerald-500" />
                        <span>Saved</span>
                      </>
                    ) : (
                      <>
                        <Bookmark className="w-3.5 h-3.5" />
                        <span>Save</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {externalLinks.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-2">
            <span className="text-[11px] text-slate-400 font-semibold">Expand search externally:</span>
            {externalLinks.map((lnk) => (
              <a
                key={lnk.label}
                href={lnk.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] font-bold px-3 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-indigo-600 dark:text-indigo-300 inline-flex items-center gap-1 hover:underline"
              >
                <span>{lnk.label}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            ))}
          </div>
        )}
      </div>

      {/* Section D: Lightweight Learning Progress & Bookmarks */}
      <div className="p-6 rounded-3xl bg-white dark:bg-midnight-900 border border-slate-200 dark:border-white/10 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            My Learning Progress &amp; Bookmarks
          </h2>
          {(bookmarks.length > 0 || exploredTopics.length > 0) && (
            <button
              type="button"
              onClick={() => persistProgress([], [])}
              className="text-[11px] font-bold text-rose-500 inline-flex items-center gap-1 hover:underline"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Learning History</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="space-y-2">
            <p className="font-bold text-slate-700 dark:text-slate-300">
              Explored Topics ({exploredTopics.length})
            </p>
            {exploredTopics.length === 0 ? (
              <p className="text-slate-400">Search a music lesson above to track topics you have explored.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {exploredTopics.map((t) => (
                  <span
                    key={t}
                    className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold text-[11px]"
                  >
                    ✓ {t}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <p className="font-bold text-slate-700 dark:text-slate-300">
              Saved Bookmarks ({bookmarks.length})
            </p>
            {bookmarks.length === 0 ? (
              <p className="text-slate-400">Bookmark any video guide or music course to revisit it here.</p>
            ) : (
              <div className="space-y-1.5">
                {bookmarks.map((b) => (
                  <div
                    key={b.id}
                    className="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70"
                  >
                    <a
                      href={b.url || '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold truncate hover:underline text-studio-blue dark:text-cyan-300"
                    >
                      [{b.kind}] {b.title}
                    </a>
                    <button
                      type="button"
                      onClick={() => toggleBookmark(b)}
                      className="text-rose-400 hover:text-rose-500 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
