import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Plus,
  Sparkles,
  Trash2,
  Check,
  Copy,
  Calendar,
  Zap,
  X,
  Smartphone,
  RotateCcw,
  Pencil,
  SlidersHorizontal,
  LogOut,
  Cloud,
  CloudCheck,
  Loader2,
  Home,
  CalendarDays,
  Share,
  UserRound,
  Palette,
  Type,
  Leaf,
  Moon,
  UsersRound,
  Crown,
  ChevronDown,
  Download,
  FileText,
  Table2,
} from 'lucide-react';
import {
  analyzeBridges2026,
  getFrenchHolidays,
  getHolidayCalendarSummary,
  formatShortDateFr,
  BridgeOpportunity,
} from './holidays2026';
import { getBookableLeaveDates } from './leaveDates';
import { usePWAInstall } from './usePWAInstall';
import { WeatherBadge } from './WeatherBadge';
import { EscapadesPanel } from './EscapadesPanel';
import { InstallInstructionsModal } from './components/InstallInstructionsModal';
import { useWeather } from './useWeather';
import { forecastMonthlyRttBalance } from './rttForecast';
import {
  DailyWeather,
  fetchDailyWeather,
  geocodeCity,
  weatherDescription,
  WeatherLocation,
} from './weather';
import { supabase } from './supabase';
import { fetchUserSettings, syncToCloud } from './syncService';
import {
  acceptDuoInvitation,
  createDuoInvitation,
  DuoRelationship,
  getDuoRelationship,
  getPartnerCalendar,
  PartnerCalendar,
  unlinkDuo,
} from './duoService';
import {
  acceptCalendarGroupInvitation,
  CalendarGroup,
  createCalendarGroup,
  createCalendarGroupInvitation,
  getCalendarGroups,
  getGroupCalendar,
  GroupCalendar,
} from './groupService';
import { useAuth } from './context/AuthContext';
import { ProTestAccessButton } from './ProTestAccessButton';
import { TravelArtwork } from './components/TravelArtwork';
import { PaywallModal } from './components/PaywallModal';
import { DayActionModal, DayWeatherModal } from './components/DayActionModal';
import { AppTour } from './components/AppTour';
import { OnboardingData, OnboardingWizard } from './components/OnboardingWizard';
import { calculateLeaveBalances } from './quotaBalances';
import { downloadLeavesCsv, downloadLeavesIcs } from './exportUtils';
import {
  enableDuoPushNotifications,
  notifyDuoLeaveChange as sendDuoLeaveChange,
} from './pushNotifications';

export interface LeaveItem {
  id: number;
  type: 'CP' | 'RTT';
  date: string; // YYYY-MM-DD
  days: number;
  halfDay?: 'morning' | 'afternoon';
  label?: string;
  recordedAt?: string;
}

const STORAGE_KEY = 'joursoff_data';
const QUOTA_STORAGE_KEY = 'joursoff_quotas_2026';
const PERSONALIZATION_STORAGE_KEY = 'joursoff_personalization';
const PROFILE_STORAGE_KEY = 'joursoff_profile';
const CALENDAR_VIEW_STORAGE_KEY = 'joursoff_calendar_view';

type CalendarViewMode = 'mine' | 'partner' | 'duo' | 'group';

type StoredCalendarView = {
  mode: CalendarViewMode;
  selectedGroupId: string;
  showPartnerInDuo: boolean;
};

const DEFAULT_CALENDAR_VIEW: StoredCalendarView = {
  mode: 'mine',
  selectedGroupId: '',
  showPartnerInDuo: true,
};

function isCalendarViewMode(value: unknown): value is CalendarViewMode {
  return value === 'mine' || value === 'partner' || value === 'duo' || value === 'group';
}

function readStoredCalendarView(): StoredCalendarView {
  try {
    const raw = localStorage.getItem(CALENDAR_VIEW_STORAGE_KEY);
    if (!raw) return DEFAULT_CALENDAR_VIEW;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return DEFAULT_CALENDAR_VIEW;
    const candidate = parsed as Record<string, unknown>;
    return {
      mode: isCalendarViewMode(candidate.mode) ? candidate.mode : DEFAULT_CALENDAR_VIEW.mode,
      selectedGroupId: typeof candidate.selectedGroupId === 'string' ? candidate.selectedGroupId : '',
      showPartnerInDuo: typeof candidate.showPartnerInDuo === 'boolean' ? candidate.showPartnerInDuo : true,
    };
  } catch {
    return DEFAULT_CALENDAR_VIEW;
  }
}

type UserProfile = {
  name: string;
  avatar: string;
  departureCity: WeatherLocation | null;
};

const DEFAULT_PROFILE: UserProfile = {
  name: '',
  avatar: '👋',
  departureCity: null,
};

type Quotas = {
  cp: number;
  rtt: number;
  rttMode: 'fixed' | 'monthly';
  rttMonthly: number;
  rttCurrentBalance: number;
  rttBalanceDate: string;
  rttMax: number | null;
  periodStart: string;
  periodEnd: string;
};

function getDefaultQuotas(): Quotas {
  return {
    cp: 25,
    rtt: 10,
    rttMode: 'fixed',
    rttMonthly: 1,
    rttCurrentBalance: 10,
    rttBalanceDate: toLocalIsoDate(new Date()),
    rttMax: 10,
    periodStart: '01-01',
    periodEnd: '12-31',
  };
}

function getQuotaPeriod(referenceDate: string, periodStart: string, periodEnd: string) {
  const referenceMonthDay = referenceDate.slice(5);
  let startYear = Number(referenceDate.slice(0, 4));
  if (referenceMonthDay < periodStart) startYear -= 1;
  const endYear = startYear + (periodEnd <= periodStart ? 1 : 0);

  return {
    start: `${startYear}-${periodStart}`,
    end: `${endYear}-${periodEnd}`,
  };
}

function toLocalIsoDate(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

type Personalization = {
  theme: 'indigo' | 'emerald' | 'oled' | 'pastel' | 'seasonal' | 'midnight' | 'autumn' | 'abstract' | 'ocean' | 'lavender';
  font: 'jakarta' | 'system' | 'rounded' | 'serif' | 'mono' | 'humanist';
};

const FREE_AVATARS = ['👋', '😁', '😎', '🐱'];
const GROUP_MEMBER_BADGE_COLORS = [
  'bg-violet-600',
  'bg-sky-600',
  'bg-rose-600',
  'bg-amber-600',
  'bg-teal-600',
  'bg-pink-600',
  'bg-cyan-700',
  'bg-orange-600',
];
const PRO_AVATARS = [
  '🐼', '🦊', '🌿', '🤔', '😴', '🤖', '🚀', '🌈', '🍎', '🍕', '🍦', '🐶',
  '🦉', '🐻', '👽', '🤡', '👻', '☠️', '🧡', '💜', '🔥', '⭐', '✨', '🎉',
  '🎁', '📅', '🗺️', '✈️', '💻', '💡', '🎵', '🌸',
];
const ALL_AVATARS = [...FREE_AVATARS, ...PRO_AVATARS];

function isPersonalization(value: unknown): value is Personalization {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    (candidate.theme === 'indigo' ||
      candidate.theme === 'emerald' ||
      candidate.theme === 'oled' ||
      candidate.theme === 'pastel' ||
      candidate.theme === 'seasonal' ||
      candidate.theme === 'midnight' ||
      candidate.theme === 'autumn' ||
      candidate.theme === 'abstract' ||
      candidate.theme === 'ocean' ||
      candidate.theme === 'lavender') &&
    (candidate.font === 'jakarta' ||
      candidate.font === 'system' ||
      candidate.font === 'rounded' ||
      candidate.font === 'serif' ||
      candidate.font === 'mono' ||
      candidate.font === 'humanist')
  );
}

type ToastState = {
  message: string;
  undo?: () => void;
};

export default function App() {
  const {
    user,
    isPro,
    setIsPro,
    hasCompletedOnboarding,
    completeOnboarding,
    loading: authInitializing,
  } = useAuth();
  const [leaves, setLeaves] = useState<LeaveItem[]>([]);
  const leavesRef = React.useRef(leaves);
  const [quotas, setQuotas] = useState<Quotas>(getDefaultQuotas);
  const [personalization, setPersonalization] = useState<Personalization>({ theme: 'indigo', font: 'jakarta' });
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [settingsLoadedForUser, setSettingsLoadedForUser] = useState<string | null>(null);

  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [profileNameInput, setProfileNameInput] = useState(profile.name);
  const [profileCityInput, setProfileCityInput] = useState(profile.departureCity?.name.split(',')[0] ?? '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [duoRelationship, setDuoRelationship] = useState<DuoRelationship | null>(null);
  const [partnerCalendar, setPartnerCalendar] = useState<PartnerCalendar | null>(null);
  const [calendarGroups, setCalendarGroups] = useState<CalendarGroup[]>([]);
  const [groupCalendar, setGroupCalendar] = useState<GroupCalendar | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState(() => readStoredCalendarView().selectedGroupId);
  const [visibleGroupMembers, setVisibleGroupMembers] = useState<Record<string, boolean>>({});
  const [groupNameInput, setGroupNameInput] = useState('');
  const [groupInviteInput, setGroupInviteInput] = useState('');
  const [groupInviteCode, setGroupInviteCode] = useState('');
  const [groupBusy, setGroupBusy] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);
  const [duoInviteInput, setDuoInviteInput] = useState('');
  const [duoBusy, setDuoBusy] = useState(false);
  const [duoError, setDuoError] = useState<string | null>(null);
  const [calendarViewMode, setCalendarViewMode] = useState<CalendarViewMode>(() => readStoredCalendarView().mode);
  const [showPartnerInDuo, setShowPartnerInDuo] = useState(() => readStoredCalendarView().showPartnerInDuo);
  const [weatherByCity, setWeatherByCity] = useState<Record<string, DailyWeather[]>>({});
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isInstallHelpOpen, setIsInstallHelpOpen] = useState(false);
  const [isAppTourOpen, setIsAppTourOpen] = useState(false);
  const [paywallFeature, setPaywallFeature] = useState<string | null>(null);
  const [selectedDayActionDate, setSelectedDayActionDate] = useState<string | null>(null);
  const [selectedWeatherDate, setSelectedWeatherDate] = useState<string | null>(null);
  const [selectedEscapadeDate, setSelectedEscapadeDate] = useState<string | null>(null);
  const openPaywallModal = (feature: string) => setPaywallFeature(feature);
  // Guard : empêche la double-sync (INITIAL_SESSION + SIGNED_IN)
  const hasSyncedRef = React.useRef(false);
  const activeUserIdRef = React.useRef<string | null>(null);

  // UI state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isQuotaModalOpen, setIsQuotaModalOpen] = useState(false);
  const [quotaFocusField, setQuotaFocusField] = useState<'cp' | 'rtt'>('cp');
  const [quotaCpInput, setQuotaCpInput] = useState<string>(String(quotas.cp));
  const [quotaRttInput, setQuotaRttInput] = useState<string>(String(quotas.rtt));
  const [quotaMonthlyRttInput, setQuotaMonthlyRttInput] = useState<string>(String(quotas.rttMonthly));
  const [quotaRttBalanceInput, setQuotaRttBalanceInput] = useState<string>(String(quotas.rttCurrentBalance));
  const [quotaRttBalanceDateInput, setQuotaRttBalanceDateInput] = useState(quotas.rttBalanceDate);
  const [quotaRttMaxInput, setQuotaRttMaxInput] = useState(quotas.rttMax === null ? '' : String(quotas.rttMax));
  const [quotaRttHasMax, setQuotaRttHasMax] = useState(quotas.rttMax !== null);
  const [quotaRttModeInput, setQuotaRttModeInput] = useState<Quotas['rttMode']>(quotas.rttMode);
  const initialQuotaPeriod = getQuotaPeriod(
    toLocalIsoDate(new Date()),
    quotas.periodStart,
    quotas.periodEnd
  );
  const [quotaPeriodStartInput, setQuotaPeriodStartInput] = useState(initialQuotaPeriod.start);
  const [quotaPeriodEndInput, setQuotaPeriodEndInput] = useState(initialQuotaPeriod.end);

  const [activeBridgeFilter, setActiveBridgeFilter] = useState<'prioritaires' | 'tous'>('prioritaires');
  const weatherForecastDays = isPro ? 7 : 3;
  const { forecasts: weatherForecasts, error: calendarWeatherError } = useWeather(weatherForecastDays + 1);
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [activeView, setActiveView] = useState<'calendar' | 'optimizer' | 'holidays'>('calendar');
  const [oneClickType, setOneClickType] = useState<'RTT' | 'CP'>('RTT');
  const [toastMessage, setToastMessage] = useState<ToastState | null>(null);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const toastTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectedYearLeaves = useMemo(
    () => leaves.filter((leave) => leave.date.startsWith(`${selectedYear}-`) && leave.days > 0),
    [leaves, selectedYear],
  );
  const printPartnerLeaves = useMemo(
    () => partnerCalendar?.leaves.filter((leave) =>
      leave.date.startsWith(`${selectedYear}-`) && leave.days > 0
    ) ?? [],
    [partnerCalendar, selectedYear],
  );
  const printPartnerVisible = Boolean(
    partnerCalendar &&
    ((calendarViewMode === 'duo' && showPartnerInDuo) || calendarViewMode === 'partner')
  );

  const [leftViewMode, setLeftViewMode] = useState<'calendrier' | 'liste'>('calendrier');
  const [calendarMonthIndex, setCalendarMonthIndex] = useState<number>(new Date().getMonth());
  const currentCalendarDayRef = React.useRef<HTMLButtonElement | null>(null);

  // Form state for manual leave modal
  const [formType, setFormType] = useState<'CP' | 'RTT'>('CP');
  const [formDate, setFormDate] = useState<string>(new Date().toLocaleDateString('sv'));
  const [formEndDate, setFormEndDate] = useState<string>(new Date().toLocaleDateString('sv'));
  const [formDayPart, setFormDayPart] = useState<'full' | 'morning' | 'afternoon'>('full');
  const [formLabel, setFormLabel] = useState<string>('');

  // PWA install hook
  const { isInstallable, isInstalled, isIOSSafari, install } = usePWAInstall();

  const clearLocalAccountData = useCallback(() => {
    leavesRef.current = [];
    setLeaves([]);
    setQuotas(getDefaultQuotas());
    setPersonalization({ theme: 'indigo', font: 'jakarta' });
    setProfile(DEFAULT_PROFILE);
    setProfileNameInput(DEFAULT_PROFILE.name);
    setProfileCityInput('');
    setCalendarViewMode('mine');
    setSelectedGroupId('');
    setShowPartnerInDuo(true);
    setDuoRelationship(null);
    setPartnerCalendar(null);
    for (const key of [STORAGE_KEY, QUOTA_STORAGE_KEY, PERSONALIZATION_STORAGE_KEY, PROFILE_STORAGE_KEY, CALENDAR_VIEW_STORAGE_KEY]) {
      localStorage.removeItem(key);
    }
  }, []);

  // Sync depuis le cloud (une seule fois par session grâce au ref)
  const syncFromCloud = useCallback(async (userId: string, force = false) => {
    if (!force && hasSyncedRef.current) return;
    hasSyncedRef.current = true;
    setIsSyncing(true);
    try {
      const { leaves: cloudLeaves, quotas: cloudQuotas } = await fetchUserSettings(userId);
      if (activeUserIdRef.current !== userId) return;
      const accountLeaves = cloudLeaves ?? [];
      leavesRef.current = accountLeaves;
      setLeaves(accountLeaves);
      if (cloudQuotas) {
        setQuotas((current) => ({ ...current, ...cloudQuotas }));
      } else {
        setQuotas(getDefaultQuotas());
      }
    } catch (e) {
      console.error('Erreur syncFromCloud:', e);
    } finally {
      if (activeUserIdRef.current === userId) setIsSyncing(false);
    }
  }, []);

  // Load and clear account-specific data as the shared auth context changes.
  useEffect(() => {
    if (authInitializing) return;
    activeUserIdRef.current = user?.id ?? null;
    if (user) {
      setIsAuthModalOpen(false);
      syncFromCloud(user.id);
    } else {
      setSettingsLoadedForUser(null);
      hasSyncedRef.current = false;
      clearLocalAccountData();
      setIsAuthModalOpen(true);
    }
  }, [authInitializing, clearLocalAccountData, syncFromCloud, user]);

  // Persist only while an account is signed in.
  useEffect(() => {
    if (!user || settingsLoadedForUser !== user.id) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(leaves));
  }, [leaves, settingsLoadedForUser, user]);

  useEffect(() => {
    if (!user || settingsLoadedForUser !== user.id) return;
    localStorage.setItem(QUOTA_STORAGE_KEY, JSON.stringify(quotas));
  }, [quotas, settingsLoadedForUser, user]);

  useEffect(() => {
    if (!user || settingsLoadedForUser !== user.id) return;
    localStorage.setItem(PERSONALIZATION_STORAGE_KEY, JSON.stringify(personalization));
  }, [personalization, settingsLoadedForUser, user]);

  useEffect(() => {
    if (!user || settingsLoadedForUser !== user.id) return;
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  }, [profile, settingsLoadedForUser, user]);

  useEffect(() => {
    if (!user) return;
    localStorage.setItem(CALENDAR_VIEW_STORAGE_KEY, JSON.stringify({
      mode: calendarViewMode,
      selectedGroupId,
      showPartnerInDuo,
    } satisfies StoredCalendarView));
  }, [calendarViewMode, selectedGroupId, showPartnerInDuo, user]);

  useEffect(() => {
    if (!user) return;
    const metadata = user.user_metadata;
    let storedPersonalization: Personalization | null = null;
    let storedProfile: Partial<UserProfile> | null = null;
    try {
      const personalizationRaw = localStorage.getItem(PERSONALIZATION_STORAGE_KEY);
      const profileRaw = localStorage.getItem(PROFILE_STORAGE_KEY);
      if (personalizationRaw) {
        const parsed: unknown = JSON.parse(personalizationRaw);
        if (isPersonalization(parsed)) storedPersonalization = parsed;
      }
      if (profileRaw) {
        const parsed: unknown = JSON.parse(profileRaw);
        if (parsed && typeof parsed === 'object') {
          const candidate = parsed as Partial<UserProfile>;
          storedProfile = {
            ...(typeof candidate.name === 'string' ? { name: candidate.name } : {}),
            ...(typeof candidate.avatar === 'string' ? { avatar: candidate.avatar } : {}),
            ...(candidate.departureCity === null ||
              (candidate.departureCity &&
                typeof candidate.departureCity.name === 'string' &&
                typeof candidate.departureCity.latitude === 'number' &&
                typeof candidate.departureCity.longitude === 'number')
              ? { departureCity: candidate.departureCity }
              : {}),
          };
        }
      }
    } catch (error) {
      console.error('Impossible de charger les préférences locales :', error);
    }
    if (isPersonalization(metadata?.personalization)) {
      setPersonalization(metadata.personalization);
    } else if (storedPersonalization) {
      setPersonalization(storedPersonalization);
    }
    const storedCity = metadata?.departure_city;
    const departureCity: WeatherLocation | null | undefined =
      storedCity === null
        ? null
        : storedCity &&
            typeof storedCity.name === 'string' &&
            typeof storedCity.latitude === 'number' &&
            typeof storedCity.longitude === 'number'
          ? {
              name: storedCity.name,
              latitude: storedCity.latitude,
              longitude: storedCity.longitude,
            }
          : undefined;
    setProfile((current) => ({
      ...current,
      name: typeof metadata?.display_name === 'string' && metadata.display_name.trim()
        ? metadata.display_name.trim()
        : storedProfile?.name ?? current.name,
      avatar: typeof metadata?.avatar_emoji === 'string'
        ? metadata.avatar_emoji
        : storedProfile?.avatar ?? current.avatar,
      ...(departureCity === undefined && storedProfile?.departureCity !== undefined
        ? { departureCity: storedProfile.departureCity }
        : {}),
      ...(departureCity !== undefined ? { departureCity } : {}),
    }));
    setSettingsLoadedForUser(user.id);
  }, [user]);

  useEffect(() => {
    setIsAppTourOpen(Boolean(
      user &&
      hasCompletedOnboarding &&
      user.user_metadata.has_completed_app_tour !== true
    ));
  }, [hasCompletedOnboarding, user, user?.user_metadata.has_completed_app_tour]);

  const updateLeaves = (nextLeaves: LeaveItem[]) => {
    leavesRef.current = nextLeaves;
    setLeaves(nextLeaves);
  };

  const refreshDuoData = useCallback(async () => {
    if (!isPro) {
      throw new Error('Le partage Duo est réservé aux membres Pro.');
    }
    const relationship = await getDuoRelationship();
    setDuoRelationship(relationship);
    if (relationship?.status === 'accepted') {
      const calendar = await getPartnerCalendar();
      setPartnerCalendar(calendar);
      setDuoRelationship({
        ...relationship,
        partnerName: calendar.partnerName,
        partnerAvatar: calendar.partnerAvatar,
      });
    } else {
      setPartnerCalendar(null);
    }
  }, [isPro]);

  const refreshCalendarGroups = useCallback(async () => {
    const groups = await getCalendarGroups();
    setCalendarGroups(groups);
    setGroupError(null);
    return groups;
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (authInitializing) return;
    if (!user || !isPro) {
      setDuoRelationship(null);
      setPartnerCalendar(null);
      if (!user) setDuoError(null);
      setCalendarViewMode('mine');
      return;
    }

    void (async () => {
      try {
        const relationship = await getDuoRelationship();
        if (cancelled) return;
        setDuoRelationship(relationship);
        if (relationship?.status === 'accepted') {
          const calendar = await getPartnerCalendar();
          if (cancelled) return;
          setPartnerCalendar(calendar);
          setDuoRelationship({
            ...relationship,
            partnerName: calendar.partnerName,
            partnerAvatar: calendar.partnerAvatar,
          });
        } else {
          setPartnerCalendar(null);
          setCalendarViewMode((mode) => (mode === 'duo' || mode === 'partner' ? 'mine' : mode));
        }
        setDuoError(null);
      } catch (error) {
        if (cancelled) return;
        setDuoError(error instanceof Error ? error.message : 'Impossible de charger le partage Duo.');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authInitializing, isPro, user]);

  useEffect(() => {
    if (authInitializing) return;
    if (!user) {
      setCalendarGroups([]);
      setGroupCalendar(null);
      setSelectedGroupId('');
      setGroupError(null);
      return;
    }
    if (!isPro) {
      setCalendarGroups([]);
      setGroupCalendar(null);
      setSelectedGroupId('');
      return;
    }
    let cancelled = false;
    void getCalendarGroups().then((groups) => {
      if (!cancelled) {
        setCalendarGroups(groups);
        setGroupError(null);
      }
    }).catch((error: unknown) => {
      if (!cancelled) {
        setGroupError(error instanceof Error ? error.message : 'Impossible de charger les groupes.');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isPro, user]);

  useEffect(() => {
    if (authInitializing) return;
    if (!isPro && (calendarViewMode === 'group' || calendarViewMode === 'duo' || calendarViewMode === 'partner')) {
      setCalendarViewMode('mine');
      setGroupCalendar(null);
      return;
    }
    if (!isPro || calendarViewMode !== 'group' || !selectedGroupId) return;
    let cancelled = false;
    setGroupCalendar(null);
    void getGroupCalendar(selectedGroupId).then((calendar) => {
      if (cancelled) return;
      setGroupCalendar(calendar);
      setVisibleGroupMembers((current) => {
        const next = { ...current };
        calendar.members.forEach((member) => {
          if (next[member.id] === undefined) next[member.id] = true;
        });
        return next;
      });
      setGroupError(null);
    }).catch((error: unknown) => {
      if (!cancelled) {
        setGroupError(error instanceof Error ? error.message : 'Impossible de charger le calendrier du groupe.');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [authInitializing, calendarViewMode, isPro, selectedGroupId]);

  useEffect(() => {
    if (authInitializing || !user || settingsLoadedForUser !== user.id) return;
    if (!isPro && personalization.theme !== 'indigo') {
      setPersonalization((current) => ({ ...current, theme: 'indigo' }));
    }
  }, [authInitializing, isPro, personalization.theme, settingsLoadedForUser, user]);

  useEffect(() => {
    if (authInitializing || !user || settingsLoadedForUser !== user.id) return;
    if (!isPro && ['serif', 'mono', 'humanist'].includes(personalization.font)) {
      setPersonalization((current) => ({ ...current, font: 'jakarta' }));
    }
  }, [authInitializing, isPro, personalization.font, settingsLoadedForUser, user]);

  useEffect(() => {
    if (authInitializing || !user || settingsLoadedForUser !== user.id) return;
    if (!isPro && !FREE_AVATARS.includes(profile.avatar)) {
      setProfile((current) => ({ ...current, avatar: '👋' }));
    }
  }, [authInitializing, isPro, profile.avatar, settingsLoadedForUser, user]);

  const triggerHaptic = () => {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(15);
    }
  };

  const showToast = (message: string, undo?: () => void) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMessage({ message, undo });
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, undo ? 6000 : 3200);
  };

  useEffect(() => () => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
  }, []);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSuccess(null);
    setAuthSubmitting(true);

    try {
      if (authMode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: authEmail,
          password: authPassword,
        });
        if (error) throw error;
        setIsAuthModalOpen(false);
        showToast('Connexion réussie ! Vos données sont synchronisées.');
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: authEmail,
          password: authPassword,
        });
        if (error) throw error;
        setAuthSuccess(data.session
          ? 'Compte créé avec succès.'
          : 'Compte créé. Confirmez votre adresse email pour pouvoir vous connecter.');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Erreur d'authentification";
      setAuthError(msg);
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthSuccess(null);
    setAuthSubmitting(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin },
      });
      if (error) throw error;
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Connexion Google impossible.');
      setAuthSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        setAuthError(`Déconnexion impossible : ${error.message}`);
        return;
      }
      activeUserIdRef.current = null;
      clearLocalAccountData();
      setIsAuthModalOpen(true);
    } catch (error) {
      setAuthError(`Déconnexion impossible : ${error instanceof Error ? error.message : 'Erreur inconnue.'}`);
    }
  };

  const handleSetProStatus = async (value: boolean) => {
    try {
      await setIsPro(value);
      setProfileError(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Impossible de mettre à jour le statut Pro.';
      setProfileError(message);
      showToast(message);
    }
  };

  const handleSaveProfile = async () => {
    const name = profileNameInput.trim();
    const city = profileCityInput.trim();
    if (!name) {
      setProfileError('Saisissez votre nom.');
      return;
    }

    setProfileSaving(true);
    setProfileError(null);
    let departureCity: WeatherLocation | null = city ? profile.departureCity : null;
    let cityError: string | null = null;
    if (city) {
      try {
        departureCity = await geocodeCity(city);
      } catch (error) {
        cityError = error instanceof Error ? error.message : 'Ville introuvable.';
      }
    }

    setProfile({ ...profile, name, departureCity });
    if (cityError) setProfileError(cityError);

    try {
      if (user) {
        const { error } = await supabase.auth.updateUser({
          data: {
            display_name: name,
            avatar_emoji: profile.avatar,
            departure_city: departureCity,
          },
        });
        if (error) throw error;
        if (!cityError) {
          const { data: cityUpdated, error: cityErrorResult } = await supabase.rpc('update_my_departure_city', {
            p_departure_city: departureCity?.name ?? null,
          });
          if (cityErrorResult) throw cityErrorResult;
          if (cityUpdated !== true) throw new Error('Supabase n’a pas confirmé la mise à jour de la ville.');
        }
      }
      showToast(cityError ? 'Profil enregistré. La ville de départ n’a pas été modifiée.' : 'Profil et ville de départ enregistrés.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Impossible d’enregistrer le profil.';
      setProfileError(`Profil enregistré sur cet appareil. Synchronisation du compte impossible : ${message}`);
    } finally {
      setProfileSaving(false);
    }
  };

  const handleCompleteOnboarding = async (data: OnboardingData) => {
    if (isSyncing) {
      throw new Error('Votre calendrier est encore en cours de synchronisation. Patientez un instant puis réessayez.');
    }
    const renewalStart = `${String(data.renewalMonth).padStart(2, '0')}-01`;
    const renewalEndMonth = data.renewalMonth === 1 ? 12 : data.renewalMonth - 1;
    const renewalEnd = `${String(renewalEndMonth).padStart(2, '0')}-${String(
      new Date(2000, renewalEndMonth, 0).getDate()
    ).padStart(2, '0')}`;
    const today = toLocalIsoDate(new Date());
    const nextQuotas: Quotas = {
      ...getDefaultQuotas(),
      cp: data.annualCp,
      rtt: data.annualRtt,
      rttMode: data.rttMode,
      rttMonthly: data.monthlyRtt,
      rttCurrentBalance: data.hasRtt && data.rttMode === 'monthly' ? 0 : data.annualRtt,
      rttBalanceDate: today,
      rttMax: data.hasRtt ? data.annualRtt : 0,
      periodStart: renewalStart,
      periodEnd: renewalEnd,
    };

    if (!await syncToCloud(leaves, nextQuotas)) {
      throw new Error('Impossible de synchroniser vos soldes. Vérifiez votre connexion puis réessayez.');
    }
    await completeOnboarding(data);
    setQuotas(nextQuotas);
    setProfile((current) => ({
      ...current,
      departureCity: data.departureCity ?? current.departureCity,
    }));
    if (data.departureCity) {
      setProfileCityInput(data.departureCity.name.split(',')[0]);
    }
  };

  const handleTourStepChange = useCallback((step: number) => {
    if (step === 0) {
      setActiveView('calendar');
      setIsAuthModalOpen(false);
    } else if (step === 1) {
      setActiveView('optimizer');
      setIsAuthModalOpen(false);
    } else if (step === 2) {
      setIsAuthModalOpen(true);
    } else {
      setIsAuthModalOpen(false);
      setActiveView('calendar');
    }
  }, []);

  const handleCompleteAppTour = async () => {
    if (!user) throw new Error('Connectez-vous pour enregistrer la visite guidée.');
    const { error } = await supabase.auth.updateUser({
      data: { has_completed_app_tour: true },
    });
    if (error) throw error;
    setIsAppTourOpen(false);
  };

  const handleSelectAvatar = async (avatar: string) => {
    setProfile((current) => ({ ...current, avatar }));
    if (!user) return;
    try {
      const { error } = await supabase.auth.updateUser({
        data: {
          display_name: profile.name,
          avatar_emoji: avatar,
          departure_city: profile.departureCity,
        },
      });
      if (error) {
        setProfileError(`Avatar enregistré sur cet appareil. Synchronisation du compte impossible : ${error.message}`);
        return;
      }
      setProfileError(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Erreur de synchronisation.';
      setProfileError(`Avatar enregistré sur cet appareil. Synchronisation du compte impossible : ${message}`);
    }
  };

  const handleSavePersonalization = async (nextPersonalization: Personalization) => {
    setPersonalization(nextPersonalization);
    if (!user) return;

    setProfileError(null);
    try {
      const { error } = await supabase.auth.updateUser({
        data: { personalization: nextPersonalization },
      });
      if (error) throw error;
      showToast('Thème et police enregistrés dans votre profil.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Erreur de synchronisation.';
      setProfileError(`Personnalisation appliquée sur cet appareil, mais non enregistrée dans le profil : ${message}`);
    }
  };

  const openProfileSettings = () => {
    setProfileNameInput(profile.name);
    setProfileCityInput(profile.departureCity?.name.split(',')[0] ?? '');
    setProfileError(null);
    setDuoError(null);
    setIsAuthModalOpen(true);
    if (user && isPro) {
      void refreshDuoData().catch((error: unknown) => {
        setDuoError(error instanceof Error ? error.message : 'Impossible de rafraîchir le partage Duo.');
      });
    }
  };

  const handleRefreshDuo = async () => {
    if (!isPro) {
      openPaywallModal('le partage Duo');
      return;
    }
    setDuoBusy(true);
    setDuoError(null);
    try {
      await refreshDuoData();
      showToast('Calendrier Duo actualisé.');
    } catch (error) {
      setDuoError(error instanceof Error ? error.message : 'Impossible de rafraîchir le partage Duo.');
    } finally {
      setDuoBusy(false);
    }
  };

  const handleEnableDuoPush = async () => {
    setDuoBusy(true);
    setDuoError(null);
    try {
      await enableDuoPushNotifications();
      showToast('Notifications Duo activées.');
    } catch (error) {
      setDuoError(error instanceof Error ? error.message : 'Impossible d’activer les notifications Duo.');
    } finally {
      setDuoBusy(false);
    }
  };

  const notifyDuoLeaveChangeIfNeeded = async (
    action: 'added' | 'removed',
    entries: LeaveItem[],
  ) => {
    if (calendarViewMode !== 'duo' || duoRelationship?.status !== 'accepted') return;
    try {
      await sendDuoLeaveChange(action, entries.map((leave) => ({
        date: leave.date,
        type: leave.type,
        days: leave.days,
        ...(leave.halfDay ? { halfDay: leave.halfDay } : {}),
      })));
    } catch (error) {
      console.warn('Notification Duo non envoyée :', error);
    }
  };

  const handleCreateDuoInvitation = async () => {
    if (!isPro) {
      openPaywallModal('le partage Duo');
      return;
    }
    if (!user) {
      setDuoError('Connectez-vous pour créer un code de partage.');
      return;
    }
    setDuoBusy(true);
    setDuoError(null);
    try {
      await createDuoInvitation();
      await refreshDuoData();
      showToast('Code de partage créé.');
    } catch (error) {
      setDuoError(error instanceof Error ? error.message : 'Impossible de créer un code de partage.');
    } finally {
      setDuoBusy(false);
    }
  };

  const handleAcceptDuoInvitation = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isPro) {
      openPaywallModal('le partage Duo');
      return;
    }
    if (!user) {
      setDuoError('Connectez-vous pour rejoindre un partage Duo.');
      return;
    }
    setDuoBusy(true);
    setDuoError(null);
    try {
      await acceptDuoInvitation(duoInviteInput);
      setDuoInviteInput('');
      await refreshDuoData();
      setCalendarViewMode('duo');
      showToast('Calendrier Duo connecté.');
    } catch (error) {
      setDuoError(error instanceof Error ? error.message : 'Impossible de rejoindre ce partage.');
    } finally {
      setDuoBusy(false);
    }
  };

  const handleUnlinkDuo = async () => {
    if (!window.confirm('Délier les comptes ? Le calendrier partagé ne sera plus visible.')) return;
    setDuoBusy(true);
    setDuoError(null);
    try {
      await unlinkDuo();
      setDuoRelationship(null);
      setPartnerCalendar(null);
      setCalendarViewMode('mine');
      showToast('Partage Duo désactivé.');
    } catch (error) {
      setDuoError(error instanceof Error ? error.message : 'Impossible de désactiver le partage.');
    } finally {
      setDuoBusy(false);
    }
  };

  const handleCopyDuoCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      showToast('Code copié dans le presse-papiers.');
    } catch {
      setDuoError('Impossible de copier le code. Sélectionnez-le pour le copier manuellement.');
    }
  };

  const handleCreateCalendarGroup = async () => {
    if (!user) {
      setGroupError('Connectez-vous pour créer un groupe.');
      return;
    }
    if (!isPro) {
      openPaywallModal('la gestion des groupes');
      return;
    }
    setGroupBusy(true);
    setGroupError(null);
    try {
      const group = await createCalendarGroup(groupNameInput);
      await refreshCalendarGroups();
      setGroupNameInput('');
      setSelectedGroupId(group.id);
      setCalendarViewMode('group');
      showToast(`Groupe « ${group.name} » créé.`);
    } catch (error) {
      setGroupError(error instanceof Error ? error.message : 'Impossible de créer le groupe.');
    } finally {
      setGroupBusy(false);
    }
  };

  const handleCreateCalendarGroupInvitation = async () => {
    if (!isPro || !selectedGroupId) {
      if (!isPro) openPaywallModal('la gestion des groupes');
      else setGroupError('Sélectionnez un groupe Pro pour créer un code d’invitation.');
      return;
    }
    setGroupBusy(true);
    setGroupError(null);
    try {
      setGroupInviteCode(await createCalendarGroupInvitation(selectedGroupId));
    } catch (error) {
      setGroupError(error instanceof Error ? error.message : 'Impossible de créer le code d’invitation.');
    } finally {
      setGroupBusy(false);
    }
  };

  const handleAcceptCalendarGroupInvitation = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user) {
      setGroupError('Connectez-vous pour rejoindre un groupe.');
      return;
    }
    if (!isPro) {
      openPaywallModal('la gestion des groupes');
      return;
    }
    setGroupBusy(true);
    setGroupError(null);
    try {
      const joinedGroupId = await acceptCalendarGroupInvitation(groupInviteInput);
      setGroupInviteInput('');
      await refreshCalendarGroups();
      setSelectedGroupId(joinedGroupId);
      setCalendarViewMode('group');
      showToast('Groupe rejoint.');
    } catch (error) {
      setGroupError(error instanceof Error ? error.message : 'Impossible de rejoindre le groupe.');
    } finally {
      setGroupBusy(false);
    }
  };

  const handleCopyCalendarGroupCode = async () => {
    if (!groupInviteCode) return;
    try {
      await navigator.clipboard.writeText(groupInviteCode);
      showToast('Code du groupe copié.');
    } catch {
      setGroupError('Impossible de copier le code. Sélectionnez-le pour le copier manuellement.');
    }
  };

  const openQuotaEditor = (target: 'cp' | 'rtt') => {
    setQuotaCpInput(String(quotas.cp));
    setQuotaRttInput(String(quotas.rtt));
    setQuotaMonthlyRttInput(String(quotas.rttMonthly));
    setQuotaRttBalanceInput(String(quotas.rttMode === 'monthly' ? rttRemaining : quotas.rttCurrentBalance));
    setQuotaRttBalanceDateInput(todayStr);
    setQuotaRttMaxInput(quotas.rttMax === null ? '' : String(quotas.rttMax));
    setQuotaRttHasMax(quotas.rttMax !== null);
    setQuotaRttModeInput(quotas.rttMode);
    const currentPeriod = getQuotaPeriod(
      toLocalIsoDate(new Date()),
      quotas.periodStart,
      quotas.periodEnd
    );
    setQuotaPeriodStartInput(currentPeriod.start);
    setQuotaPeriodEndInput(currentPeriod.end);
    setQuotaFocusField(target);
    setIsQuotaModalOpen(true);
  };

  const handleSaveQuotas = async (e: React.FormEvent) => {
    e.preventDefault();
    const newCp = parseFloat(quotaCpInput);
    const newRtt = parseFloat(quotaRttInput);
    const newMonthlyRtt = parseFloat(quotaMonthlyRttInput);
    const newRttBalance = parseFloat(quotaRttBalanceInput);
    const newRttMax = quotaRttHasMax ? parseFloat(quotaRttMaxInput) : null;
    const periodStartDate = new Date(`${quotaPeriodStartInput}T00:00:00`);
    const periodEndDate = new Date(`${quotaPeriodEndInput}T00:00:00`);
    if (
      !Number.isFinite(newCp) || newCp < 0 ||
      !Number.isFinite(newRtt) || newRtt < 0 ||
      !Number.isFinite(newMonthlyRtt) || newMonthlyRtt < 0 ||
      (quotaRttModeInput === 'monthly' && (!Number.isFinite(newRttBalance) || newRttBalance < 0)) ||
      (quotaRttHasMax && (newRttMax === null || !Number.isFinite(newRttMax) || newRttMax < 0)) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(quotaRttBalanceDateInput) ||
      quotaRttBalanceDateInput > todayStr ||
      !Number.isFinite(periodStartDate.getTime()) ||
      !Number.isFinite(periodEndDate.getTime()) ||
      periodEndDate < periodStartDate
    ) return;

    const newQuotas: Quotas = {
      cp: newCp,
      rtt: newRtt,
      rttMode: quotaRttModeInput,
      rttMonthly: newMonthlyRtt,
      rttCurrentBalance: quotaRttModeInput === 'monthly' ? newRttBalance : quotas.rttCurrentBalance,
      rttBalanceDate: quotaRttModeInput === 'monthly' ? quotaRttBalanceDateInput : quotas.rttBalanceDate,
      rttMax: quotaRttHasMax ? newRttMax : null,
      periodStart: quotaPeriodStartInput.slice(5),
      periodEnd: quotaPeriodEndInput.slice(5),
    };
    setQuotas(newQuotas);
    setIsQuotaModalOpen(false);
    showToast('Vos soldes ont été mis à jour.');
    await syncToCloud(leaves, newQuotas);
  };

  const todayStr = toLocalIsoDate(new Date());
  const weatherForecastEndDate = (() => {
    const endDate = new Date();
    endDate.setDate(endDate.getDate() + weatherForecastDays);
    return toLocalIsoDate(endDate);
  })();
  const activeQuotaPeriod = useMemo(
    () => getQuotaPeriod(todayStr, quotas.periodStart, quotas.periodEnd),
    [todayStr, quotas.periodStart, quotas.periodEnd]
  );

  const { cpRemaining, rttRemaining, cpUsed, rttUsed, rttAllowance } = useMemo(
    () => calculateLeaveBalances(leaves, quotas, todayStr),
    [leaves, quotas, todayStr]
  );
  const rttNearLimit = quotas.rttMode === 'monthly' &&
    quotas.rttMax !== null &&
    quotas.rttMax > 0 &&
    rttRemaining >= quotas.rttMax * 0.8;

  const getRttBalanceAtDate = (date: string) => quotas.rttMode === 'monthly'
    ? forecastMonthlyRttBalance(
      rttRemaining,
      quotas.rttMonthly,
      quotas.rttMax,
      quotas.rttBalanceDate,
      todayStr,
      date,
      leaves.flatMap((leave) => {
        if (leave.type !== 'RTT' || !leave.recordedAt || leave.date < todayStr) return [];
        const recordedAt = new Date(leave.recordedAt).getTime();
        const balanceDate = new Date(`${quotas.rttBalanceDate}T00:00:00`).getTime();
        return recordedAt >= balanceDate && recordedAt <= Date.now()
          ? [{ date: leave.date, days: Number(leave.days) || 0 }]
          : [];
      })
    )
    : rttRemaining;

  const leaveRangePreview = useMemo(
    () => {
      if (!formDate || !formEndDate || formEndDate < formDate) return null;
      if (formDayPart === 'full') {
        return getBookableLeaveDates(formDate, formEndDate, leaves.map((leave) => leave.date));
      }
      const cursor = new Date(`${formDate}T12:00:00`);
      const isWorkday = cursor.getDay() !== 0 && cursor.getDay() !== 6;
      const isHoliday = getFrenchHolidays(cursor.getFullYear()).some((holiday) => holiday.date === formDate);
      const alreadyBooked = leaves.some((leave) => leave.date === formDate);
      return {
        dates: formDate === formEndDate && isWorkday && !isHoliday && !alreadyBooked ? [formDate] : [],
        weekdays: Number(isWorkday),
        holidaysSkipped: Number(isHoliday),
        existingSkipped: Number(alreadyBooked),
        weekendsSkipped: Number(!isWorkday),
      };
    },
    [formDate, formEndDate, formDayPart, leaves]
  );

  // Ponts et jours fériés calculés dynamiquement selon l'année choisie
  const selectedHolidays = useMemo(() => getFrenchHolidays(selectedYear), [selectedYear]);

  const allBridges = useMemo(() => {
    return analyzeBridges2026(selectedHolidays);
  }, [selectedHolidays]);

  const holidaySummary = useMemo(() => {
    return getHolidayCalendarSummary(selectedHolidays);
  }, [selectedHolidays]);

  const nextRestDay = useMemo(() => {
    const holidays = [
      ...getFrenchHolidays(new Date().getFullYear()),
      ...getFrenchHolidays(new Date().getFullYear() + 1),
    ];
    const holidayDates = new Set(holidays.map((holiday) => holiday.date));
    const upcomingDates = new Set([
      ...holidays.map((holiday) => holiday.date),
      ...leaves.filter((leave) => leave.date >= todayStr).map((leave) => leave.date),
    ]);
    const date = [...upcomingDates].sort().find((candidate) => candidate >= todayStr);
    if (!date) return null;
    const dateHolidays = holidays.filter((holiday) => holiday.date === date);
    const dateLeaves = leaves.filter((leave) => leave.date === date);
    const dateParts = date.split('-').map(Number);
    const dateAtNoon = new Date(dateParts[0], dateParts[1] - 1, dateParts[2], 12);
    const todayParts = todayStr.split('-').map(Number);
    const todayAtNoon = new Date(todayParts[0], todayParts[1] - 1, todayParts[2], 12);
    return {
      date,
      daysUntil: Math.round((dateAtNoon.getTime() - todayAtNoon.getTime()) / 86400000),
      description: [
        ...dateHolidays.map((holiday) => holiday.name),
        ...dateLeaves.map((leave) => `${leave.type} posé`),
      ].join(' · '),
      isHoliday: holidayDates.has(date),
    };
  }, [leaves, todayStr]);

  const displayedBridges = useMemo(() => {
    // Filtre 1 : retirer les ponts déjà passés (bridgeDates tous dans le passé)
    const future = allBridges.filter(
      (b) => b.bridgeDates.some((d) => d >= todayStr)
    );
    // Filtre 2 : prioritaires ou tous
    if (activeBridgeFilter === 'prioritaires') {
      return future.filter((b) => b.kind === 'pont_royal' || b.kind === 'viaduc');
    }
    return future;
  }, [allBridges, activeBridgeFilter, todayStr]);

  useEffect(() => {
    if (activeView !== 'optimizer') return;
    if (!profile.departureCity) {
      setWeatherByCity({});
      setWeatherLoading(false);
      setWeatherError(null);
      return;
    }
    const controller = new AbortController();
    setWeatherLoading(true);
    setWeatherError(null);
    setWeatherByCity({});

    fetchDailyWeather(profile.departureCity, controller.signal, weatherForecastDays + 1).then((forecasts) => {
      if (controller.signal.aborted) return;
      setWeatherByCity({ [profile.departureCity!.name]: forecasts });
      setWeatherLoading(false);
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      setWeatherError(error instanceof Error ? error.message : 'Météo de la ville de départ indisponible pour le moment.');
      setWeatherByCity({});
      setWeatherLoading(false);
    });

    return () => controller.abort();
  }, [activeView, profile.departureCity, isPro, selectedYear, weatherForecastDays]);

  // Check if a bridge opportunity is already booked
  const isBridgeBooked = (bridge: BridgeOpportunity) => {
    return bridge.bridgeDates.every((date) =>
      leaves
        .filter((leave) => leave.date === date)
        .reduce((days, leave) => days + (Number(leave.days) || 0), 0) >= 1
    );
  };

  const getBridgeAdditionalCost = (bridge: BridgeOpportunity) =>
    bridge.bridgeDates.reduce((cost, date) => {
      const bookedDays = leaves
        .filter((leave) => leave.date === date)
        .reduce((days, leave) => days + (Number(leave.days) || 0), 0);
      return cost + Math.max(0, 1 - Math.min(1, bookedDays));
    }, 0);

  // 1-Click book or unbook bridge
  const handleOneClickBridge = async (bridge: BridgeOpportunity) => {
    const alreadyBooked = isBridgeBooked(bridge);

    if (alreadyBooked) {
      const removedItems = leaves.filter((item) => bridge.bridgeDates.includes(item.date));
      const removedIds = new Set(removedItems.map((item) => item.id));
      const updated = leaves.filter((item) => !removedIds.has(item.id));
      updateLeaves(updated);
      triggerHaptic();
      showToast(`Pont de ${bridge.holidayName} retiré de vos jours posés.`, () => {
        const restored = [...leavesRef.current, ...removedItems].sort((a, b) => a.date.localeCompare(b.date));
        updateLeaves(restored);
        void syncToCloud(restored, quotas);
      });
      await syncToCloud(updated, quotas);
      await notifyDuoLeaveChangeIfNeeded('removed', removedItems);
      return;
    }

    const additionalCost = getBridgeAdditionalCost(bridge);
    const balanceDate = bridge.bridgeDates.reduce((latest, date) => date > latest ? date : latest, todayStr);
    const currentBalance = oneClickType === 'RTT'
      ? getRttBalanceAtDate(balanceDate)
      : cpRemaining;
    if (additionalCost > currentBalance) {
      showToast(`Solde ${oneClickType} insuffisant à la date du pont : ${formatFrNumber(currentBalance)} disponible${currentBalance === 1 ? '' : 's'}, ${additionalCost} nécessaire${additionalCost === 1 ? '' : 's'}.`);
      return;
    }

    const recordedAt = new Date().toISOString();
    const newEntries: LeaveItem[] = bridge.bridgeDates.flatMap((dateStr, idx) => {
      const dayLeaves = leaves.filter((leave) => leave.date === dateStr);
      const bookedDays = dayLeaves.reduce((days, leave) => days + (Number(leave.days) || 0), 0);
      const daysToBook = Math.max(0, 1 - Math.min(1, bookedDays));
      if (daysToBook === 0) return [];
      const halfDay = daysToBook === 0.5
        ? dayLeaves.some((leave) => leave.halfDay === 'morning') ? 'afternoon' : 'morning'
        : undefined;
      return [{
        id: Date.now() + idx,
        type: oneClickType,
        date: dateStr,
        days: daysToBook,
        ...(halfDay ? { halfDay } : {}),
        recordedAt,
        label: `Pont ${bridge.holidayName}`,
      }];
    });

    if (newEntries.length > 0) {
      const updated = [...leaves, ...newEntries].sort((a, b) => a.date.localeCompare(b.date));
      updateLeaves(updated);
      triggerHaptic();
      showToast(
        `+${newEntries.length} ${oneClickType} posé (${bridge.bridgeLabel}) → ${bridge.totalOffDays} jours de repos !`,
        () => {
          const newIds = new Set(newEntries.map((item) => item.id));
          const restored = leavesRef.current.filter((item) => !newIds.has(item.id));
          updateLeaves(restored);
          void syncToCloud(restored, quotas);
        }
      );
      await syncToCloud(updated, quotas);
      await notifyDuoLeaveChangeIfNeeded('added', newEntries);
    }
  };

  // Manual form submission
  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formDate || !formEndDate || formEndDate < formDate) {
      showToast('Choisissez une plage de dates valide.');
      return;
    }

    if (formDayPart !== 'full' && formDate !== formEndDate) {
      showToast('Une demi-journée doit porter sur une seule date.');
      return;
    }
    const range = formDayPart === 'full'
      ? getBookableLeaveDates(formDate, formEndDate, leaves.map((leave) => leave.date))
      : leaveRangePreview;
    const datesToBook = range?.dates ?? [];

    if (datesToBook.length === 0) {
      showToast(formDayPart === 'full'
        ? 'Aucun jour ouvré disponible dans cette plage.'
        : 'Cette date est un week-end, un jour férié ou déjà posée.');
      return;
    }

    const recordedAt = new Date().toISOString();
    const daysPerEntry = formDayPart === 'full' ? 1 : 0.5;
    const newItems: LeaveItem[] = datesToBook.map((date, index) => ({
      id: Date.now() + index,
      type: formType,
      date,
      days: daysPerEntry,
      ...(formDayPart !== 'full' ? { halfDay: formDayPart } : {}),
      recordedAt,
      label: formLabel.trim() || undefined,
    }));
    const updated = [...leaves, ...newItems].sort((a, b) => a.date.localeCompare(b.date));
    updateLeaves(updated);
    triggerHaptic();
    setIsModalOpen(false);
    setFormLabel('');
    setFormDate(formEndDate);
    setFormEndDate(formEndDate);
    setFormDayPart('full');
    showToast(
      `${formatFrNumber(datesToBook.length * daysPerEntry)} jour${datesToBook.length * daysPerEntry === 1 ? '' : 's'} (${formType}) ajouté${datesToBook.length > 1 ? 's' : ''}.`,
      () => {
        const newIds = new Set(newItems.map((item) => item.id));
        const restored = leavesRef.current.filter((item) => !newIds.has(item.id));
        updateLeaves(restored);
        void syncToCloud(restored, quotas);
      }
    );
    await syncToCloud(updated, quotas);
    await notifyDuoLeaveChangeIfNeeded('added', newItems);
  };

  const handleDeleteLeave = async (id: number) => {
    const removedItem = leaves.find((item) => item.id === id);
    const updated = leaves.filter((item) => item.id !== id);
    updateLeaves(updated);
    triggerHaptic();
    if (removedItem) {
      showToast(`${removedItem.type} retiré du calendrier.`, () => {
        const restored = [...leavesRef.current, removedItem].sort((a, b) => a.date.localeCompare(b.date));
        updateLeaves(restored);
        void syncToCloud(restored, quotas);
      });
    }
    await syncToCloud(updated, quotas);
    if (removedItem) await notifyDuoLeaveChangeIfNeeded('removed', [removedItem]);
  };

  const openModalWithDate = (dateStr: string) => {
    triggerHaptic();
    setSelectedYear(Number(dateStr.slice(0, 4)));
    setFormDate(dateStr);
    setFormEndDate(dateStr);
    setFormDayPart('full');
    setFormType(oneClickType);
    setIsModalOpen(true);
  };

  const openNewLeaveModal = () => {
    const currentYear = new Date().getFullYear();
    const initialDate = selectedYear > currentYear ? `${selectedYear}-01-01` : todayStr;
    setFormDate(initialDate);
    setFormEndDate(initialDate);
    setFormDayPart('full');
    setFormType('CP');
    setIsModalOpen(true);
  };

  const formatFrNumber = (n: number) => n.toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
  const MONTH_NAMES_FR = [
    'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
    'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'
  ];

  const calendarMonths = useMemo(() => {
    const [startYear, startMonth] = activeQuotaPeriod.start.split('-').map(Number);
    const [endYear, endMonth] = activeQuotaPeriod.end.split('-').map(Number);
    const months: {
      year: number;
      monthIndex: number;
      label: string;
      cells: ({ dayNumber: number; dateStr: string; isWeekend: boolean } | null)[];
    }[] = [];
    const monthCursor = new Date(startYear, startMonth - 1, 1);
    const finalMonth = new Date(endYear, endMonth - 1, 1);

    while (monthCursor <= finalMonth) {
      const year = monthCursor.getFullYear();
      const monthIndex = monthCursor.getMonth();
      const firstDay = new Date(year, monthIndex, 1);
      const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
      const startDay = firstDay.getDay() === 0 ? 7 : firstDay.getDay();
      const cells: ({ dayNumber: number; dateStr: string; isWeekend: boolean } | null)[] = [];
      for (let blank = 1; blank < startDay; blank++) cells.push(null);
      for (let day = 1; day <= daysInMonth; day++) {
        const date = new Date(year, monthIndex, day);
        cells.push({
          dayNumber: day,
          dateStr: toLocalIsoDate(date),
          isWeekend: date.getDay() === 0 || date.getDay() === 6,
        });
      }
      months.push({
        year,
        monthIndex,
        label: `${MONTH_NAMES_FR[monthIndex]} ${year}`,
        cells,
      });
      monthCursor.setMonth(monthCursor.getMonth() + 1);
    }
    return months;
  }, [activeQuotaPeriod]);

  useEffect(() => {
    if (activeView !== 'calendar') return;
    const timeout = window.setTimeout(() => {
      currentCalendarDayRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
        inline: 'nearest',
      });
    }, 300);
    return () => window.clearTimeout(timeout);
  }, [activeView, calendarMonths]);

  const calendarCells = useMemo(() => {
    const year = selectedYear;
    const firstDay = new Date(year, calendarMonthIndex, 1);
    const daysInMonth = new Date(year, calendarMonthIndex + 1, 0).getDate();
    const startDay = firstDay.getDay() === 0 ? 7 : firstDay.getDay();
    const cells: ({ dayNumber: number; dateStr: string; isWeekend: boolean } | null)[] = [];
    for (let blank = 1; blank < startDay; blank++) cells.push(null);
    for (let day = 1; day <= daysInMonth; day++) {
      const date = new Date(year, calendarMonthIndex, day);
      cells.push({
        dayNumber: day,
        dateStr: toLocalIsoDate(date),
        isWeekend: date.getDay() === 0 || date.getDay() === 6,
      });
    }
    return cells;
  }, [calendarMonthIndex, selectedYear]);

  const themeOptions: {
    value: Personalization['theme'];
    label: string;
    icon: React.ElementType;
    premium: boolean;
  }[] = [
    { value: 'indigo', label: 'Indigo', icon: Palette, premium: false },
    { value: 'emerald', label: 'Émeraude', icon: Leaf, premium: true },
    { value: 'oled', label: 'OLED', icon: Moon, premium: true },
    { value: 'pastel', label: 'Pastel', icon: Sparkles, premium: true },
    { value: 'seasonal', label: 'Saisonnier', icon: CalendarDays, premium: true },
    { value: 'midnight', label: 'Midnight', icon: Moon, premium: true },
    { value: 'autumn', label: 'Autumn', icon: Leaf, premium: true },
    { value: 'abstract', label: 'Abstract', icon: Sparkles, premium: true },
    { value: 'ocean', label: 'Océan', icon: Cloud, premium: true },
    { value: 'lavender', label: 'Lavande', icon: Sparkles, premium: true },
  ];
  const fontOptions: { value: Personalization['font']; label: string; premium: boolean }[] = [
    { value: 'jakarta', label: 'Plus Jakarta Sans', premium: false },
    { value: 'system', label: 'Système', premium: false },
    { value: 'rounded', label: 'Arrondie', premium: false },
    { value: 'serif', label: 'Sérif', premium: true },
    { value: 'mono', label: 'Monospace', premium: true },
    { value: 'humanist', label: 'Humaniste', premium: true },
  ];
  const calendarViewOptions = [
    { id: 'mine', label: 'Moi', description: 'Mon calendrier', icon: CalendarDays, premium: false },
    ...(partnerCalendar ? [
      { id: 'partner', label: 'Partenaire', description: `Calendrier de ${partnerCalendar.partnerName}`, icon: UserRound, premium: true },
    ] : []),
    { id: 'duo', label: 'Duo', description: 'Vue superposée', icon: UsersRound, premium: true },
    { id: 'groups', label: 'Groupes', description: 'Gérer les groupes', icon: UsersRound, premium: true },
    ...(isPro ? calendarGroups.map((group) => ({
      id: `group:${group.id}`,
      label: group.name,
      description: `Groupe ${group.name}`,
      icon: UsersRound,
      premium: false,
    })) : []),
  ];
  const storedDepartureCity = user?.user_metadata.departure_city;
  const onboardingInitialCity = profile.departureCity?.name.split(',')[0] ??
    (storedDepartureCity &&
      typeof storedDepartureCity === 'object' &&
      'name' in storedDepartureCity &&
      typeof storedDepartureCity.name === 'string'
      ? storedDepartureCity.name.split(',')[0]
      : '');

  if (authInitializing) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-500">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
          Vérification de votre compte…
        </div>
      </div>
    );
  }

  return (
    <div
      data-theme={personalization.theme}
      data-season={['hiver', 'hiver', 'printemps', 'printemps', 'printemps', 'ete', 'ete', 'ete', 'automne', 'automne', 'automne', 'hiver'][new Date().getMonth()]}
      style={{
        fontFamily: personalization.font === 'system'
          ? 'system-ui, -apple-system, sans-serif'
          : personalization.font === 'rounded'
            ? 'ui-rounded, "Arial Rounded MT Bold", system-ui, sans-serif'
            : personalization.font === 'serif'
              ? 'Georgia, "Times New Roman", serif'
              : personalization.font === 'mono'
                ? 'ui-monospace, SFMono-Regular, Menlo, monospace'
                : personalization.font === 'humanist'
                  ? '"Trebuchet MS", Arial, sans-serif'
                  : '"Plus Jakarta Sans", system-ui, sans-serif',
      }}
      className="app-root min-h-screen bg-slate-50 text-slate-900 flex flex-col"
    >
      <header className="sticky top-0 z-30 flex min-h-16 items-center justify-between gap-2 border-b border-slate-200/80 bg-white/90 px-2 shadow-xs backdrop-blur-md sm:gap-3 sm:px-8">
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-3">
          <img src="/icon-192.png" alt="Logo CongésZen" className="h-8 w-8 shrink-0 rounded-xl object-cover shadow-md shadow-emerald-500/20 sm:h-10 sm:w-10 sm:rounded-2xl" />
          <div className="min-w-0">
            <a href="#top" className="text-sm font-extrabold tracking-tight text-emerald-700 sm:text-lg">
              CongésZen
            </a>
            {user && profile.name.trim() && (
              <p className="hidden truncate text-xs text-slate-500 sm:block">
                Bonjour {profile.name.trim()} 👋
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          {!isInstalled && (isInstallable || isIOSSafari) && (
            <button
              type="button"
              onClick={() => {
                if (isInstallable) void install();
                else setIsInstallHelpOpen(true);
              }}
              aria-label="Installer CongésZen"
              className="flex shrink-0 items-center gap-1 rounded-xl bg-emerald-50 px-2 py-2 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 sm:gap-1.5 sm:px-2.5 sm:text-xs"
            >
              <Smartphone className="h-4 w-4" />
              <span className="sm:hidden">Installer</span>
              <span className="hidden sm:inline">Installer l&apos;app</span>
            </button>
          )}
          <button
            onClick={openProfileSettings}
            aria-label="Ouvrir le profil et les réglages"
            className="relative flex h-8 w-8 items-center justify-center rounded-full bg-indigo-50 text-indigo-700 hover:bg-indigo-100 cursor-pointer sm:h-9 sm:w-9"
          >
            <span className="text-base" aria-hidden="true">{profile.avatar}</span>
            {isPro && (
              <span
                title="Compte Pro actif"
                className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-white bg-amber-400 text-[8px] font-black text-amber-950 shadow-sm"
              >
                <Crown className="h-2.5 w-2.5" />
              </span>
            )}
          </button>
          <button
            onClick={openProfileSettings}
            aria-label={isSyncing ? 'Synchronisation en cours' : user ? 'Sauvegarde automatique active' : 'Données enregistrées sur cet appareil'}
            title={user ? 'Sauvegarde auto' : 'Sauvegarde locale'}
            className="hidden rounded-xl p-2 hover:bg-slate-100 sm:flex"
          >
            {isSyncing ? (
              <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            ) : user ? (
              <CloudCheck className="h-4 w-4 text-emerald-600" />
            ) : (
              <Cloud className="h-4 w-4 text-slate-400" />
            )}
          </button>
          <button
            type="button"
            onClick={openNewLeaveModal}
            aria-label="Poser un jour off"
            className="flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-indigo-600 px-2 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-indigo-700 sm:px-4"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">Poser un jour off</span>
          </button>
        </div>
      </header>

      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="toast-enter fixed bottom-24 sm:bottom-5 right-4 sm:right-5 z-50 bg-slate-900 text-white text-xs font-semibold px-4 py-3 rounded-2xl shadow-lg flex items-center gap-2.5 max-w-[calc(100vw-2rem)]"
        >
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage.message}</span>
          {toastMessage.undo && (
            <button
              type="button"
              onClick={() => {
                const undo = toastMessage.undo;
                if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
                toastTimerRef.current = null;
                setToastMessage(null);
                if (undo) undo();
              }}
              className="ml-2 shrink-0 rounded-lg bg-white/15 px-2.5 py-1.5 font-extrabold text-white transition hover:bg-white/25 active:scale-95"
            >
              Annuler
            </button>
          )}
        </div>
      )}

      <main id="top" className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 py-5 sm:py-8 pb-24 sm:pb-8">
        <InstallInstructionsModal
          isOpen={isInstallHelpOpen}
          onClose={() => setIsInstallHelpOpen(false)}
          isIOS={isIOSSafari}
        />
        {isIOSSafari && (
          <aside className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-100 bg-emerald-50/80 px-3 py-2.5 text-[11px] leading-relaxed text-emerald-900">
            <Share className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            <p>
              Pour installer : appuyez sur <strong>Partager ⎋</strong> puis{' '}
              <strong>« Sur l’écran d’accueil »</strong>.
            </p>
          </aside>
        )}
        <nav aria-label="Vues principales" className="hidden sm:flex gap-2 mb-5">
          {[
            { id: 'calendar', label: 'Calendrier', icon: CalendarDays },
            { id: 'optimizer', label: 'Optimiseur de ponts', icon: Zap },
            { id: 'holidays', label: 'Jours fériés', icon: Calendar },
          ].map((view) => {
            const Icon = view.icon;
            return (
              <button
                key={view.id}
                type="button"
                onClick={() => setActiveView(view.id as typeof activeView)}
                data-tour={view.id === 'optimizer' ? 'optimizer' : undefined}
                aria-current={activeView === view.id ? 'page' : undefined}
                className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition active:scale-95 ${
                  activeView === view.id
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-white text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Icon className="h-4 w-4" />
                {view.label}
              </button>
            );
          })}
        </nav>

        {activeView === 'calendar' && (
          <section key={activeView} aria-label="Calendrier annuel" data-tour="calendar" className="view-enter space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="text-xl font-extrabold text-slate-900">
                  {calendarViewMode === 'partner'
                    ? `Calendrier de ${partnerCalendar?.partnerName ?? 'mon partenaire'}`
                    : calendarViewMode === 'duo'
                      ? 'Vue Duo / Superposée'
                      : calendarViewMode === 'group'
                        ? `Groupe · ${groupCalendar?.name ?? calendarGroups.find((group) => group.id === selectedGroupId)?.name ?? ''}`
                        : 'Mon calendrier'}
                </h1>
                <p className="mt-1 text-xs text-slate-500">
                  Période de validité · {formatShortDateFr(activeQuotaPeriod.start)} {activeQuotaPeriod.start.slice(0, 4)} – {formatShortDateFr(activeQuotaPeriod.end)} {activeQuotaPeriod.end.slice(0, 4)}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-3 text-[11px]">
                <label className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-600 shadow-sm">
                  Année
                  <select
                    aria-label="Année du calendrier"
                    value={selectedYear}
                    onChange={(event) => setSelectedYear(Number(event.target.value))}
                    className="bg-transparent font-extrabold text-indigo-700 focus:outline-none"
                  >
                    {[new Date().getFullYear(), new Date().getFullYear() + 1].map((year) => (
                      <option key={year} value={year}>{year}</option>
                    ))}
                  </select>
                </label>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      if (!isPro) {
                        openPaywallModal('l’export du calendrier');
                        return;
                      }
                      setIsExportMenuOpen((open) => !open);
                    }}
                    className="flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-extrabold text-indigo-700 shadow-sm hover:bg-indigo-100"
                    aria-haspopup="menu"
                    aria-expanded={isExportMenuOpen}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Exporter
                    {!isPro && <Crown className="h-3 w-3 fill-amber-400 text-amber-600" />}
                    {isPro && <ChevronDown className="h-3 w-3" />}
                  </button>
                  {isPro && isExportMenuOpen && (
                    <div role="menu" className="absolute right-0 top-full z-40 mt-2 w-64 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          downloadLeavesIcs(selectedYearLeaves, selectedYear);
                          setIsExportMenuOpen(false);
                          showToast('Calendrier exporté au format .ics.');
                        }}
                        className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-bold text-slate-700 hover:bg-slate-100"
                      >
                        <CalendarDays className="h-4 w-4 text-indigo-600" />
                        <span>
                          Calendrier (.ics)
                          <small className="block font-medium text-slate-400">Google, Apple, Outlook</small>
                        </span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          downloadLeavesCsv(selectedYearLeaves, selectedYear);
                          setIsExportMenuOpen(false);
                          showToast('Liste exportée au format CSV.');
                        }}
                        className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-bold text-slate-700 hover:bg-slate-100"
                      >
                        <Table2 className="h-4 w-4 text-emerald-600" />
                        <span>
                          Liste (.csv)
                          <small className="block font-medium text-slate-400">Excel et tableurs</small>
                        </span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsExportMenuOpen(false);
                          window.setTimeout(() => window.print(), 0);
                        }}
                        className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-bold text-slate-700 hover:bg-slate-100"
                      >
                        <FileText className="h-4 w-4 text-rose-600" />
                        <span>
                          Calendrier PDF
                          <small className="block font-medium text-slate-400">Imprimer puis « Enregistrer en PDF »</small>
                        </span>
                      </button>
                    </div>
                  )}
                </div>
                <div className="w-full min-w-0 sm:w-auto">
                  <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-400 sm:sr-only">
                    Affichage du calendrier
                  </span>
                  <div
                    role="group"
                    aria-label="Vue du calendrier"
                    className="flex w-full max-w-full snap-x gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100/80 p-1 shadow-inner sm:w-auto"
                  >
                    {calendarViewOptions.map((option) => {
                      const Icon = option.icon;
                      const isSelected = option.id.startsWith('group:')
                        ? calendarViewMode === 'group' && selectedGroupId === option.id.slice('group:'.length)
                        : calendarViewMode === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          aria-label={option.description}
                          aria-pressed={isSelected}
                          title={option.description}
                          onClick={() => {
                            if (option.premium && !isPro) {
                              openPaywallModal(option.id === 'groups' ? 'la gestion des groupes' : 'le mode Duo');
                              return;
                            }
                            if (option.id === 'groups') {
                              openProfileSettings();
                              return;
                            }
                            if (option.id.startsWith('group:')) {
                              setSelectedGroupId(option.id.slice('group:'.length));
                              setCalendarViewMode('group');
                            } else if (option.id === 'duo' && !partnerCalendar) {
                              openProfileSettings();
                            } else {
                              setCalendarViewMode(option.id as CalendarViewMode);
                            }
                          }}
                          className={`flex min-h-10 shrink-0 snap-start items-center justify-center gap-1.5 rounded-lg px-3 text-[11px] font-bold transition ${
                            isSelected
                              ? 'bg-white text-indigo-700 shadow-sm ring-1 ring-slate-200'
                              : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5 shrink-0" />
                          <span className="max-w-32 truncate">{option.label}</span>
                          {option.premium && !isPro && (
                            <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[8px] font-black leading-none text-amber-900">
                              PRO
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />CP posé</span>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-indigo-600" />RTT posé</span>
                {partnerCalendar && (calendarViewMode === 'partner' || (calendarViewMode === 'duo' && showPartnerInDuo)) && (
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-fuchsia-400" />{partnerCalendar.partnerName}</span>
                )}
                {calendarViewMode === 'duo' && partnerCalendar && (
                  <label className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-fuchsia-100 bg-white px-2.5 py-2 text-xs font-bold text-slate-600 shadow-sm">
                    <input
                      type="checkbox"
                      checked={showPartnerInDuo}
                      onChange={(event) => setShowPartnerInDuo(event.target.checked)}
                      className="accent-fuchsia-500"
                    />
                    Afficher les congés de {partnerCalendar.partnerName}
                  </label>
                )}
                {calendarViewMode === 'duo' && showPartnerInDuo && partnerCalendar && (
                  <span className="rounded-full bg-gradient-to-r from-emerald-50 to-fuchsia-50 px-2.5 py-1 font-bold text-fuchsia-700">
                    🏖️ Repos partagé
                  </span>
                )}
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-300" />Férié</span>
              </div>
            </div>
            {calendarViewMode === 'duo' && partnerCalendar && (
              <div className="grid grid-cols-1 gap-2 rounded-2xl border border-fuchsia-100 bg-gradient-to-r from-emerald-50/80 to-fuchsia-50/80 p-3 sm:grid-cols-2">
                <div className="rounded-xl border border-white/80 bg-white/80 px-3 py-2.5">
                  <p className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">Mon solde</p>
                  <p className="mt-1 text-sm font-extrabold text-slate-900">
                    {formatFrNumber(cpRemaining)} CP <span className="text-slate-300">|</span>{' '}
                    {formatFrNumber(rttRemaining)} RTT
                  </p>
                </div>
                <div className="rounded-xl border border-white/80 bg-white/80 px-3 py-2.5">
                  <p className="text-[10px] font-extrabold uppercase tracking-wide text-fuchsia-700">
                    Solde de {partnerCalendar.partnerName}
                  </p>
                  <p className="mt-1 text-sm font-extrabold text-slate-900">
                    {formatFrNumber(partnerCalendar.cpBalance)} CP <span className="text-slate-300">|</span>{' '}
                    {formatFrNumber(partnerCalendar.rttBalance)} RTT
                  </p>
                </div>
              </div>
            )}
            {calendarViewMode === 'group' && groupCalendar && (
              <div className="rounded-xl border border-violet-100 bg-violet-50/50 px-3 py-2">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold text-slate-700">Personnes dont afficher les congés</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setVisibleGroupMembers((current) => ({
                        ...current,
                        ...Object.fromEntries(groupCalendar.members.map((member) => [member.id, true])),
                      }))}
                      className="text-[10px] font-bold text-violet-700 underline underline-offset-2"
                    >
                      Tout afficher
                    </button>
                    <button
                      type="button"
                      onClick={() => setVisibleGroupMembers((current) => ({
                        ...current,
                        ...Object.fromEntries(groupCalendar.members.map((member) => [member.id, false])),
                      }))}
                      className="text-[10px] font-bold text-violet-700 underline underline-offset-2"
                    >
                      Aucun
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {groupCalendar.members.map((member, memberIndex) => (
                    <label key={member.id} className="flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={visibleGroupMembers[member.id] ?? true}
                        onChange={(event) => setVisibleGroupMembers((current) => ({
                          ...current,
                          [member.id]: event.target.checked,
                        }))}
                        className="accent-violet-600"
                      />
                      <span
                        aria-hidden="true"
                        className={`flex h-4 w-4 items-center justify-center rounded-full text-[7px] font-extrabold text-white ${GROUP_MEMBER_BADGE_COLORS[memberIndex % GROUP_MEMBER_BADGE_COLORS.length]}`}
                      >
                        {member.name.trim().slice(0, 1).toLocaleUpperCase('fr-FR')}
                      </span>
                      <span aria-hidden="true">{member.avatar}</span>
                      {member.name}
                    </label>
                  ))}
                </div>
              </div>
            )}
            {calendarViewMode === 'group' && groupError && (
              <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-[11px] text-red-700">{groupError}</p>
            )}

            {nextRestDay && (
              <aside className="rounded-2xl border border-indigo-100 bg-gradient-to-r from-indigo-50 to-sky-50 px-4 py-3 shadow-sm">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[10px] font-extrabold uppercase tracking-wide text-indigo-600">
                      Prochain repos
                    </p>
                    <p className="mt-0.5 truncate text-sm font-extrabold text-slate-900">
                      {nextRestDay.description}
                    </p>
                    <p className="text-[11px] font-medium text-slate-500">
                      {formatShortDateFr(nextRestDay.date)} · {nextRestDay.isHoliday ? 'Jour férié ou congé' : 'Congé posé'}
                    </p>
                  </div>
                  <span className="flex h-12 min-w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-white/80 px-2 text-indigo-700 shadow-sm">
                    <strong className="text-lg leading-none">{nextRestDay.daysUntil}</strong>
                    <span className="mt-0.5 text-[9px] font-bold">{nextRestDay.daysUntil === 1 ? 'JOUR' : 'JOURS'}</span>
                  </span>
                </div>
              </aside>
            )}

            <div className="grid grid-cols-2 gap-3">
              <article className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-500">CP disponibles</span>
                  <button
                    type="button"
                    onClick={() => openQuotaEditor('cp')}
                    aria-label="Modifier le solde de congés payés"
                    title="Modifier le solde de congés payés"
                    className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-indigo-600"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-1 text-2xl font-extrabold text-slate-900">
                  {formatFrNumber(cpRemaining)}
                  <span className="ml-1 text-xs font-semibold text-slate-400">j</span>
                </p>
              </article>
              <article className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-500">RTT disponibles</span>
                  <button
                    type="button"
                    onClick={() => openQuotaEditor('rtt')}
                    aria-label="Modifier le solde de RTT"
                    title="Modifier le solde de RTT"
                    className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-indigo-600"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-1 text-2xl font-extrabold text-indigo-600">
                  {formatFrNumber(rttRemaining)}
                  <span className="ml-1 text-xs font-semibold text-slate-400">j</span>
                  {quotas.rttMode === 'monthly' && quotas.rttMax !== null && (
                    <span className="ml-1 text-xs font-semibold text-slate-400">
                      / {formatFrNumber(quotas.rttMax)}
                    </span>
                  )}
                </p>
              </article>
            </div>

            <div
              role="region"
              aria-label="Mois du calendrier"
              tabIndex={0}
              className="rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500 sm:max-h-[60dvh] sm:overflow-y-auto sm:overscroll-contain"
            >
            <div className="grid grid-cols-1 gap-3 p-1 sm:grid-cols-2 xl:grid-cols-3">
              {calendarMonths.map((month) => {
                const holidays = new Map(
                  getFrenchHolidays(month.year).map((holiday) => [holiday.date, holiday])
                );
                return (
                  <article
                    key={`${month.year}-${month.monthIndex}`}
                    className="scroll-mt-20 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-sm"
                  >
                    <h2 className="mb-2 text-sm font-extrabold text-slate-800">{month.label}</h2>
                    <div className="mb-1 grid grid-cols-7 gap-1 text-center text-[9px] font-bold text-slate-400">
                      {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((day, index) => (
                        <span key={`${day}-${index}`} className={index > 4 ? 'text-slate-300' : ''}>{day}</span>
                      ))}
                    </div>
                    <div className="grid grid-cols-7 gap-1">
                      {month.cells.map((cell, index) => {
                        if (!cell) return <span key={`blank-${index}`} className="aspect-square" />;
                        const { dateStr, dayNumber, isWeekend } = cell;
                        const myDayLeaves = leaves.filter((item) => item.date === dateStr);
                        const partnerDayLeaves = partnerCalendar?.leaves.filter((item) => item.date === dateStr) ?? [];
                        const visiblePartnerDayLeaves = calendarViewMode !== 'duo' || showPartnerInDuo
                          ? partnerDayLeaves
                          : [];
                        const groupDayLeaves = groupCalendar?.id === selectedGroupId
                          ? groupCalendar.leaves.filter((item) =>
                          item.date === dateStr && visibleGroupMembers[item.memberId] !== false
                            )
                          : [];
                        const groupDayMembers = groupCalendar?.members.filter((member) =>
                          groupDayLeaves.some((item) => item.memberId === member.id)
                        ) ?? [];
                        const partnerInitial = partnerCalendar?.partnerName.trim().slice(0, 1).toLocaleUpperCase('fr-FR') ?? 'P';
                        const isSharedRest = calendarViewMode === 'duo' &&
                          myDayLeaves.length > 0 &&
                          visiblePartnerDayLeaves.length > 0;
                        const dayLeaves = calendarViewMode === 'partner'
                          ? partnerDayLeaves
                          : calendarViewMode === 'duo'
                            ? [...myDayLeaves, ...visiblePartnerDayLeaves]
                            : calendarViewMode === 'group'
                              ? groupDayLeaves
                            : myDayLeaves;
                        const leave = calendarViewMode === 'partner'
                          ? partnerDayLeaves[0]
                          : calendarViewMode === 'group'
                            ? groupDayLeaves[0]
                            : myDayLeaves[0] ?? (calendarViewMode === 'duo' ? visiblePartnerDayLeaves[0] : undefined);
                        const isPartnerOnly = Boolean(leave) && (
                          calendarViewMode === 'partner' ||
                          (calendarViewMode === 'duo' && myDayLeaves.length === 0 && visiblePartnerDayLeaves.length > 0)
                        );
                        const holiday = holidays.get(dateStr);
                        const isToday = dateStr === todayStr;
                        const isWithinWeatherForecast =
                          dateStr >= todayStr && dateStr <= weatherForecastEndDate;
                        const forecast = isWithinWeatherForecast ? weatherForecasts[dateStr] : undefined;
                        const inPeriod = dateStr >= activeQuotaPeriod.start && dateStr <= activeQuotaPeriod.end;
                        const isPast = dateStr < todayStr;
                        const pastCanBeBooked = month.year === new Date().getFullYear();
                        const hasVisibleDuoLeave = calendarViewMode === 'duo' && visiblePartnerDayLeaves.length > 0;
                        const disabled =
                          calendarViewMode === 'partner' ||
                          calendarViewMode === 'group' ||
                          (!myDayLeaves.length && !hasVisibleDuoLeave && (
                          !inPeriod ||
                          isWeekend ||
                          Boolean(holiday) ||
                          (isPast && !pastCanBeBooked)
                          ));
                        const dayColor = isSharedRest
                          ? 'bg-gradient-to-br from-emerald-500 to-fuchsia-500 text-white ring-2 ring-white shadow-sm'
                          : isPartnerOnly
                            ? 'bg-fuchsia-100 text-fuchsia-800 ring-1 ring-fuchsia-200'
                            : leave
                          ? leave.type === 'CP'
                            ? 'bg-emerald-500 text-white'
                            : 'bg-indigo-600 text-white'
                          : holiday
                            ? 'bg-amber-100 text-amber-800'
                            : !inPeriod || isWeekend || (isPast && !pastCanBeBooked)
                              ? 'text-slate-300'
                              : 'text-slate-700 hover:bg-indigo-50';
                        return (
                          <button
                            key={dateStr}
                            type="button"
                            ref={isToday ? currentCalendarDayRef : undefined}
                            disabled={disabled}
                            aria-current={isToday ? 'date' : undefined}
                            onClick={() => {
                              if (
                                calendarViewMode === 'partner' ||
                                calendarViewMode === 'group'
                              ) return;
                              if (myDayLeaves.length > 0 || hasVisibleDuoLeave) {
                                setSelectedDayActionDate(dateStr);
                              } else {
                                openModalWithDate(dateStr);
                              }
                            }}
                            title={isSharedRest
                              ? `Repos partagé · Moi ${myDayLeaves.map((item) => item.type).join(', ')} · ${partnerCalendar?.partnerName} ${visiblePartnerDayLeaves.map((item) => item.type).join(', ')}`
                              : calendarViewMode === 'duo'
                                ? [
                                    ...myDayLeaves.map((item) => `Moi · ${item.type}`),
                                    ...visiblePartnerDayLeaves.map((item) => `${partnerCalendar?.partnerName ?? 'Partenaire'} · ${item.type}`),
                                  ].join(', ') || 'Aucun congé posé'
                              : calendarViewMode === 'group'
                                ? groupDayLeaves.map((item) => `${item.memberName} · ${item.type}`).join(', ') || `Groupe ${groupCalendar?.name ?? ''} · lecture seule`
                              : leave
                                ? `${dayLeaves.map((item) => `${item.type}${item.halfDay ? ` demi-journée ${item.halfDay === 'morning' ? 'matin' : 'après-midi'}` : ''}`).join(' + ')} posé${isPartnerOnly ? ` par ${partnerCalendar?.partnerName}` : ''}${calendarViewMode !== 'partner' ? ' · toucher pour retirer' : ''}`
                              : holiday
                                ? `${holiday.name} · jour férié`
                                : !inPeriod
                                  ? 'Hors période de validité'
                                  : isPast && !pastCanBeBooked
                                    ? 'Date passée'
                                    : 'Poser un jour off'}
                            className={`calendar-day relative aspect-square rounded-lg text-[10px] font-bold transition disabled:cursor-default ${dayColor} ${isToday ? '!ring-2 !ring-emerald-500 ring-offset-2' : ''}`}
                          >
                            {calendarViewMode === 'duo' && myDayLeaves.length + visiblePartnerDayLeaves.length > 0 ? (
                              <>
                                <span className="block">{dayNumber}</span>
                                <span className="block truncate text-[8px] leading-tight">
                                  {[
                                    ...myDayLeaves.map((item) => `Moi ${item.type}`),
                                    ...visiblePartnerDayLeaves.map((item) => `${partnerInitial} ${item.type}`),
                                  ].join(' · ')}
                                </span>
                              </>
                            ) : calendarViewMode === 'group' ? (
                              <>
                                <span className="block">{dayNumber}</span>
                                {groupDayMembers.length > 0 && (
                                  <span className="flex items-center justify-center gap-0.5">
                                    {groupDayMembers.slice(0, 3).map((member) => {
                                      const memberIndex = groupCalendar?.members.findIndex((item) => item.id === member.id) ?? 0;
                                      return (
                                        <span
                                          key={member.id}
                                          aria-hidden="true"
                                          className={`flex h-3 w-3 items-center justify-center rounded-full text-[6px] font-extrabold leading-none text-white ${GROUP_MEMBER_BADGE_COLORS[memberIndex % GROUP_MEMBER_BADGE_COLORS.length]}`}
                                        >
                                          {member.name.trim().slice(0, 1).toLocaleUpperCase('fr-FR')}
                                        </span>
                                      );
                                    })}
                                    {groupDayMembers.length > 3 && (
                                      <span className="text-[7px] leading-none">+{groupDayMembers.length - 3}</span>
                                    )}
                                  </span>
                                )}
                              </>
                            ) : (
                              <>
                                <span className="block">
                                  {dayNumber}{leave ? ` ${leave.type}${leave.days === 0.5 ? ' ½' : ''}` : ''}
                                </span>
                              </>
                            )}
                            {holiday && (
                              <span className="block max-h-[1.65em] overflow-hidden break-words text-[6px] leading-[0.82] sm:text-[8px] sm:leading-tight">
                                {holiday.name}
                              </span>
                            )}
                            {forecast && (
                              <WeatherBadge
                                code={forecast.code}
                                maximumTemperature={forecast.maximumTemperature}
                              />
                            )}
                            {isSharedRest && (
                              <span
                                aria-label="Repos partagé"
                                className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full border border-white bg-white px-0.5 text-[9px] shadow"
                              >
                                🏖️
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </article>
                );
              })}
            </div>
            </div>
            <p className="text-center text-[11px] text-slate-500">
              {calendarViewMode === 'partner'
                ? `Calendrier en lecture seule de ${partnerCalendar?.partnerName ?? 'votre partenaire'}.`
                : calendarViewMode === 'group'
                  ? `Calendrier du groupe ${groupCalendar?.name ?? ''} · lecture seule. Cochez les membres à afficher.`
                : calendarViewMode === 'duo'
                  ? 'Les congés de chacun sont identifiés dans la vue. Décochez le partenaire pour masquer ses dates ; une action ne modifie que votre calendrier.'
                  : 'Touchez un jour ouvré pour le poser. Touchez un CP ou RTT posé pour le retirer.'}
            </p>
            {calendarWeatherError && (
              <p role="status" className="text-center text-[11px] text-slate-400">
                {calendarWeatherError}
              </p>
            )}
          </section>
        )}

        <div className={activeView === 'calendar' ? 'hidden' : 'grid grid-cols-1 lg:grid-cols-12 gap-8 items-start'}>
          <div className="hidden" id="soldes">
            {/* Cartes de Solde avec Barre de Progression */}
            <div className="grid grid-cols-2 gap-3.5">
              {/* Carte CP */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:shadow-sm transition flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-500 font-semibold">Congés Payés (CP)</span>
                    <button
                      type="button"
                      onClick={() => openQuotaEditor('cp')}
                      className="text-slate-400 hover:text-indigo-600 p-1.5 -mr-1.5 rounded-xl hover:bg-slate-50 transition cursor-pointer"
                      title="Modifier le solde initial de CP"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p id="cp-count" className="text-3xl font-extrabold text-slate-900 mt-1.5 font-mono-tabular">
                    {formatFrNumber(cpRemaining)}
                  </p>
                </div>

                <div className="mt-3">
                  {/* Progress Bar */}
                  <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                    <div
                      className="bg-emerald-500 h-2 rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.max(0, Math.min(100, (cpRemaining / (quotas.cp || 1)) * 100))}%`
                      }}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                    <span className="text-emerald-700 font-semibold">restants</span>
                    <button
                      type="button"
                      onClick={() => openQuotaEditor('cp')}
                      className="font-mono-tabular hover:text-indigo-600 underline decoration-dotted underline-offset-2 cursor-pointer"
                    >
                      sur {String(quotas.cp).replace('.', ',')}j
                    </button>
                  </div>
                </div>
              </div>

              {/* Carte RTT */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:shadow-sm transition flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-500 font-semibold">RTT</span>
                    <button
                      type="button"
                      onClick={() => openQuotaEditor('rtt')}
                      className="text-slate-400 hover:text-indigo-600 p-1.5 -mr-1.5 rounded-xl hover:bg-slate-50 transition cursor-pointer"
                      title="Modifier le solde initial de RTT"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p id="rtt-count" className="text-3xl font-extrabold text-indigo-600 mt-1.5 font-mono-tabular">
                    {formatFrNumber(rttRemaining)}
                  </p>
                </div>

                <div className="mt-3">
                  {/* Progress Bar */}
                  <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                    <div
                      className="bg-indigo-600 h-2 rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.max(0, Math.min(100, (rttRemaining / (rttAllowance || 1)) * 100))}%`
                      }}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                    <span className="text-indigo-600 font-semibold">restants</span>
                    <button
                      type="button"
                      onClick={() => openQuotaEditor('rtt')}
                      className="font-mono-tabular hover:text-indigo-600 underline decoration-dotted underline-offset-2 cursor-pointer"
                    >
                      sur {formatFrNumber(rttAllowance)}j
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {rttNearLimit && (
              <div
                role="status"
                className={`rounded-2xl border px-4 py-3 text-xs font-semibold ${
                  rttRemaining >= (quotas.rttMax ?? 0)
                    ? 'border-amber-300 bg-amber-50 text-amber-900'
                    : 'border-orange-200 bg-orange-50 text-orange-800'
                }`}
              >
                {rttRemaining >= (quotas.rttMax ?? 0)
                  ? `Plafond RTT atteint (${formatFrNumber(quotas.rttMax ?? 0)} j). Certaines acquisitions peuvent être perdues : pensez à poser des RTT.`
                  : `Attention : ${formatFrNumber(rttRemaining)} RTT disponibles sur ${formatFrNumber(quotas.rttMax ?? 0)}. Le plafond approche, pensez à les poser.`}
              </div>
            )}

            {/* Vue Calendrier & Liste des absences */}
            <section id="absences" className="pt-2">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2 bg-slate-200/60 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setLeftViewMode('calendrier')}
                    className={`px-3 py-1 text-xs font-bold rounded-lg transition cursor-pointer ${
                      leftViewMode === 'calendrier'
                        ? 'bg-white text-indigo-600 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    📅 Vue Calendrier
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeftViewMode('liste')}
                    className={`px-3 py-1 text-xs font-bold rounded-lg transition cursor-pointer ${
                      leftViewMode === 'liste'
                        ? 'bg-white text-indigo-600 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    📋 Jours posés ({leaves.length})
                  </button>
                </div>

                {leftViewMode === 'liste' && leaves.length > 0 && (
                  <button
                    onClick={async () => {
                      const removedLeaves = leavesRef.current;
                      updateLeaves([]);
                      triggerHaptic();
                      showToast('Tous les jours posés ont été réinitialisés.', () => {
                        const restored = [...leavesRef.current, ...removedLeaves].sort((a, b) => a.date.localeCompare(b.date));
                        updateLeaves(restored);
                        void syncToCloud(restored, quotas);
                      });
                      await syncToCloud([], quotas);
                    }}
                    className="text-xs font-semibold text-slate-500 hover:text-red-600 flex items-center gap-1 transition cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Tout effacer</span>
                  </button>
                )}
              </div>

              {/* CONTENU VUE CALENDRIER */}
              {leftViewMode === 'calendrier' ? (
                <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs space-y-3">
                  {/* Selecteur de Mois */}
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                    <button
                      type="button"
                      disabled={selectedYear === new Date().getFullYear() && calendarMonthIndex === 0}
                      onClick={() => {
                        if (calendarMonthIndex === 0) {
                          setCalendarMonthIndex(11);
                          setSelectedYear((year) => year - 1);
                        } else {
                          setCalendarMonthIndex((month) => month - 1);
                        }
                      }}
                      className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition cursor-pointer text-xs font-bold disabled:opacity-30 disabled:cursor-not-allowed"
                    >
                      ← Préc.
                    </button>
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-extrabold text-slate-900">
                        {MONTH_NAMES_FR[calendarMonthIndex]}
                      </span>
                      <select
                        aria-label="Année du calendrier"
                        value={selectedYear}
                        onChange={(event) => setSelectedYear(Number(event.target.value))}
                        className="bg-transparent text-sm font-bold text-indigo-700 focus:outline-none cursor-pointer"
                      >
                        {[new Date().getFullYear(), new Date().getFullYear() + 1].map((year) => (
                          <option key={year} value={year}>{year}</option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      disabled={selectedYear === new Date().getFullYear() + 1 && calendarMonthIndex === 11}
                      onClick={() => {
                        if (calendarMonthIndex === 11) {
                          setCalendarMonthIndex(0);
                          setSelectedYear((year) => year + 1);
                        } else {
                          setCalendarMonthIndex((month) => month + 1);
                        }
                      }}
                      className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition cursor-pointer text-xs font-bold disabled:opacity-30 disabled:cursor-not-allowed"
                    >
                      Suiv. →
                    </button>
                  </div>

                  {/* Légende du Calendrier */}
                  <div className="flex flex-wrap items-center gap-2.5 text-[11px] pt-1">
                    <span className="flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
                      <span className="text-slate-600 font-medium">CP posé</span>
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 inline-block" />
                      <span className="text-slate-600 font-medium">RTT posé</span>
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
                      <span className="text-slate-600 font-medium">Férié</span>
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-full bg-indigo-200 border border-indigo-400 inline-block" />
                      <span className="text-slate-600 font-medium">Pont conseillé</span>
                    </span>
                  </div>

                  {/* En-tête des jours de la semaine */}
                  <div className="grid grid-cols-7 text-center text-[11px] font-bold text-slate-400 gap-1 pt-1">
                    <div>Lun</div>
                    <div>Mar</div>
                    <div>Mer</div>
                    <div>Jeu</div>
                    <div>Ven</div>
                    <div className="text-slate-300">Sam</div>
                    <div className="text-slate-300">Dim</div>
                  </div>

                  {/* Grille du Calendrier */}
                  <div className="grid grid-cols-7 gap-1">
                    {calendarCells.map((cell, idx) => {
                      if (!cell) {
                        return <div key={`empty-${idx}`} className="h-10 rounded-xl bg-slate-50/50" />;
                      }

                      const { dayNumber, dateStr, isWeekend } = cell;
                      const holiday = selectedHolidays.find((h) => h.date === dateStr);
                      const leaveItem = leaves.find((l) => l.date === dateStr);
                      const bridgeOpt = allBridges.find((b) => b.bridgeDates.includes(dateStr));

                      // Vérification date passée (comparaison YYYY-MM-DD stable)
                      const todayStr = new Date().toLocaleDateString('sv'); // format YYYY-MM-DD
                      const isPast = dateStr < todayStr;
                      const canBookRetroactively = selectedYear === new Date().getFullYear();
                      const isUnavailablePast = isPast && !canBookRetroactively;

                      let cellBg = 'bg-white text-slate-800 border border-slate-200/80 hover:bg-indigo-50/60';
                      let badgeText = '';
                      let badgeStyle = '';

                      if (leaveItem) {
                        if (leaveItem.type === 'CP') {
                          cellBg = 'bg-emerald-500 text-white font-bold shadow-xs hover:bg-emerald-600';
                          badgeText = 'CP';
                          badgeStyle = 'bg-emerald-700 text-white';
                        } else {
                          cellBg = 'bg-indigo-600 text-white font-bold shadow-xs hover:bg-indigo-700';
                          badgeText = 'RTT';
                          badgeStyle = 'bg-indigo-800 text-white';
                        }
                      } else if (holiday) {
                        cellBg = isUnavailablePast
                          ? 'bg-amber-50 text-amber-300 border border-amber-100 font-extrabold cursor-default opacity-60'
                          : 'bg-amber-100 text-amber-900 border border-amber-300 font-extrabold hover:bg-amber-200';
                        badgeText = 'Férié';
                        badgeStyle = isUnavailablePast ? 'bg-amber-100 text-amber-300' : 'bg-amber-200 text-amber-950';
                      } else if (bridgeOpt && !isUnavailablePast) {
                        cellBg = 'bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold hover:bg-indigo-100';
                        badgeText = 'Pont';
                        badgeStyle = 'bg-indigo-200 text-indigo-900';
                      } else if (isWeekend || isUnavailablePast) {
                        cellBg = 'bg-slate-100/70 text-slate-300 border border-transparent cursor-default';
                      }

                      return (
                        <button
                          key={dateStr}
                          type="button"
                          disabled={isUnavailablePast && !leaveItem}
                          onClick={() => {
                            if (leaveItem) {
                              handleDeleteLeave(leaveItem.id);
                            } else if (!isWeekend && (!isPast || canBookRetroactively)) {
                              openModalWithDate(dateStr);
                            }
                          }}
                          className={`h-11 rounded-xl p-1 flex flex-col items-center justify-between text-xs transition ${isUnavailablePast && !leaveItem ? 'cursor-default' : 'cursor-pointer'} ${cellBg}`}
                          title={
                            leaveItem
                              ? `${leaveItem.type} posé le ${dateStr} (Cliquer pour supprimer)`
                              : isUnavailablePast
                              ? 'Date passée'
                              : holiday
                              ? `${holiday.name} (Jour férié)`
                              : `Cliquer pour poser un jour off le ${dateStr}`
                          }
                        >
                          <span className="font-extrabold leading-none">{dayNumber}</span>
                          {badgeText && (
                            <span className={`text-[9px] font-bold px-1 rounded truncate max-w-full ${badgeStyle}`}>
                              {badgeText}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-slate-500 text-center pt-1">
                    💡 Cliquez sur n&apos;importe quelle date du calendrier pour poser directement un jour off.
                  </p>
                </div>
              ) : (
                /* CONTENU VUE LISTE */
                <div id="leave-list" className="space-y-2.5">
                  {leaves.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-slate-200/80 p-6 text-center shadow-xs">
                      <p className="text-xs text-slate-500">
                        Aucun jour posé pour l&apos;instant. Cliquez sur un jour du calendrier ou sur{' '}
                        <strong className="text-slate-700">+ Poser en 1 clic</strong> dans
                        l&apos;Optimiseur de Ponts pour démarrer !
                      </p>
                    </div>
                  ) : (
                    leaves.map((item) => {
                      const [y, m, d] = item.date.split('-').map(Number);
                      const dateObj = new Date(y, m - 1, d);
                      const dateFormatted = dateObj.toLocaleDateString('fr-FR', {
                        weekday: 'short',
                        day: 'numeric',
                        month: 'short',
                      });

                      return (
                        <div key={item.id} className="space-y-2">
                        <div
                          className="bg-white p-3.5 rounded-2xl border border-slate-200/80 flex justify-between items-center hover:border-slate-300 transition shadow-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`text-xs font-extrabold shrink-0 ${
                                item.type === 'CP' ? 'text-emerald-700' : 'text-indigo-600'
                              }`}
                            >
                              {item.type}
                            </span>
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-xs font-semibold text-slate-800 capitalize truncate">
                              {dateFormatted}
                            </span>
                            {item.label && (
                              <>
                                <span className="text-slate-300" aria-hidden="true">
                                  ·
                                </span>
                                <span className="text-xs text-slate-500 truncate">
                                  {item.label}
                                </span>
                              </>
                            )}
                            {item.halfDay && (
                              <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                                {item.halfDay === 'morning' ? 'Matin' : 'Après-midi'}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="text-xs font-bold text-slate-700 font-mono-tabular">
                              -{String(item.days).replace('.', ',')} j
                            </span>
                            <button
                              onClick={() => handleDeleteLeave(item.id)}
                              className="text-slate-400 hover:text-red-600 p-1.5 rounded-lg hover:bg-red-50 transition cursor-pointer"
                              title="Supprimer ce jour off"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                        <EscapadesPanel date={item.date} isPro={isPro} collapsed />
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </section>
          </div>

          {/* RIGHT COLUMN (7 cols on desktop): Optimiseur de Ponts 2026 + Calendrier des 11 Jours Fériés */}
          <div className="lg:col-span-12 space-y-8">
            {/* Section Bons plans de ponts 2026 */}
            <section key={`optimizer-${activeView}`} className={activeView === 'optimizer' ? 'view-enter' : 'hidden'} id="optimiseur">
              {selectedEscapadeDate && (
                <div className="mb-5 rounded-2xl border border-indigo-100 bg-indigo-50/50 p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="text-xs font-extrabold text-indigo-900">
                      Escapade prévue pour le {formatShortDateFr(selectedEscapadeDate)}
                    </p>
                    <button
                      type="button"
                      onClick={() => setSelectedEscapadeDate(null)}
                      className="rounded-lg px-2 py-1 text-[10px] font-bold text-slate-500 hover:bg-white"
                    >
                      Fermer
                    </button>
                  </div>
                  <EscapadesPanel key={selectedEscapadeDate} date={selectedEscapadeDate} isPro={isPro} />
                </div>
              )}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-indigo-600" />
                    <h2 className="text-base font-extrabold text-slate-900">
                      Optimiseur de ponts
                    </h2>
                  </div>
                </div>

                {/* Sélecteur d'année + type de congé */}
                <div className="flex items-center gap-3 self-start sm:self-auto flex-wrap">
                  {/* Toggle année */}
                  <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
                    {[new Date().getFullYear(), new Date().getFullYear() + 1].map((yr) => (
                      <button
                        key={yr}
                        type="button"
                        onClick={() => setSelectedYear(yr)}
                        className={`px-3 py-1 text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap ${
                          selectedYear === yr
                            ? 'bg-white text-indigo-700 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {yr}
                      </button>
                    ))}
                  </div>
                  {/* Toggle CP / RTT */}
                  <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setOneClickType('RTT')}
                      className={`px-3 py-1 text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap ${
                        oneClickType === 'RTT'
                          ? 'bg-white text-indigo-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      RTT
                    </button>
                    <button
                      type="button"
                      onClick={() => setOneClickType('CP')}
                      className={`px-3 py-1 text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap ${
                        oneClickType === 'CP'
                          ? 'bg-white text-emerald-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      CP
                    </button>
                  </div>
                </div>
              </div>

              <p className="mb-3 text-[11px] text-slate-500">
                {profile.departureCity
                  ? `Météo à ${profile.departureCity.name} · prévisions jusqu'à J+${weatherForecastDays}.`
                  : 'Ville de départ non renseignée : les conseils météo et idées de sorties ne seront pas personnalisés.'}
              </p>
              {!profile.departureCity && (
                <button
                  type="button"
                  onClick={openProfileSettings}
                  className="mb-3 rounded-xl bg-sky-50 px-3 py-2 text-[11px] font-bold text-sky-800 hover:bg-sky-100"
                >
                  Ajouter ma ville de départ
                </button>
              )}
              {weatherError && (
                <p role="status" className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800">
                  {weatherError}
                </p>
              )}

              {/* Filter Tabs */}
              <div className="flex items-center gap-1 p-1 bg-slate-200/60 rounded-xl w-fit mb-4">
                <button
                  type="button"
                  onClick={() => setActiveBridgeFilter('prioritaires')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer whitespace-nowrap ${
                    activeBridgeFilter === 'prioritaires'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Ponts Mar / Mer / Jeu ({allBridges.filter(b => (b.kind === 'pont_royal' || b.kind === 'viaduc') && b.bridgeDates.some(d => d >= todayStr)).length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveBridgeFilter('tous')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer whitespace-nowrap ${
                    activeBridgeFilter === 'tous'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Avec week-ends prolongés ({allBridges.filter(b => b.bridgeDates.some(d => d >= todayStr)).length})
                </button>
              </div>

              {/* Opportunity Cards Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {displayedBridges.map((bridge, bridgeIndex) => {
                  const booked = isBridgeBooked(bridge);
                  const additionalCost = getBridgeAdditionalCost(bridge);
                  const balanceDate = bridge.bridgeDates.reduce((latest, date) => date > latest ? date : latest, todayStr);
                  const currentBalance = oneClickType === 'RTT'
                    ? getRttBalanceAtDate(balanceDate)
                    : cpRemaining;
                  const projectedBalance = currentBalance - additionalCost;
                  const hasEnoughBalance = additionalCost <= currentBalance;
                  const departureForecasts = profile.departureCity
                    ? weatherByCity[profile.departureCity.name] ?? []
                    : [];
                  const bridgeWeather = bridge.timeline.flatMap((slot) => {
                    const forecast = departureForecasts.find((day) => day.date === slot.date);
                    return forecast ? [{ ...forecast, label: slot.label }] : [];
                  });
                  return (
                    <div
                      key={bridge.id}
                      className={`bg-white rounded-2xl p-4 border shadow-sm transition flex flex-col justify-between ${
                        booked
                          ? 'border-emerald-300 bg-emerald-50/15'
                          : 'border-slate-200/80 hover:border-slate-300'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-extrabold text-slate-900">
                              {bridge.holidayName}
                            </h3>
                            <p className="text-xs text-slate-500 mt-0.5">{bridge.holidayDayLabel}</p>
                          </div>
                          <span className="shrink-0 rounded-full bg-orange-50 px-2.5 py-1 text-[10px] font-bold text-orange-700">
                            🔥 Gain +{bridge.totalOffDays}j
                          </span>
                        </div>

                        <p className="mt-2 text-xs font-semibold text-slate-700">
                          Poser le {bridge.bridgeLabel}
                        </p>

                        <TravelArtwork
                          scene="bridge"
                          label={`Week-end prolongé · ${bridge.totalOffDays} jours`}
                          className="mt-3"
                        />

                        {/* Visual Day Strip */}
                        <div className="grid grid-cols-4 sm:grid-cols-5 gap-1.5 mt-3">
                          {bridge.timeline.map((slot) => (
                            <div
                              key={slot.date}
                              className={`rounded-xl px-2 py-1.5 text-center border ${
                                slot.status === 'ferie'
                                  ? 'bg-indigo-50/70 border-indigo-200 text-indigo-900'
                                  : slot.status === 'pont'
                                  ? 'bg-amber-50/80 border-amber-300 text-amber-900'
                                  : 'bg-slate-50 border-slate-200/70 text-slate-600'
                              }`}
                            >
                              <div className="text-[11px] font-bold">
                                {slot.label}
                              </div>
                              <div className="text-[10px] font-medium mt-0.5">
                                {slot.status === 'ferie'
                                  ? 'Férié'
                                  : slot.status === 'pont'
                                  ? 'À poser'
                                  : 'Repos'}
                              </div>
                            </div>
                          ))}
                        </div>
                        {profile.departureCity && <div className="mt-3 rounded-xl bg-sky-50/80 p-3">
                          <p className="text-[10px] font-extrabold uppercase tracking-wide text-sky-800">
                            Météo du pont
                          </p>
                          {weatherLoading && bridgeWeather.length === 0 ? (
                            <p className="mt-1 text-[11px] text-sky-700">Recherche des prévisions…</p>
                          ) : bridgeWeather.length > 0 ? (
                            <>
                              <p className="mt-1 text-[11px] font-semibold text-sky-900">
                                {profile.departureCity.name} · {bridgeWeather.map((day) => {
                                  const description = weatherDescription(day.code);
                                  return `${day.label} ${description.icon} ${Math.round(day.maximumTemperature)}°`;
                                }).join(' · ')}
                              </p>
                            </>
                          ) : (
                            <p className="mt-1 text-[11px] text-sky-700">
                              Prévisions non disponibles aussi longtemps à l&apos;avance. Elles apparaîtront dans les {weatherForecastDays} prochains jours.
                            </p>
                          )}
                        </div>}
                        <EscapadesPanel
                          date={bridge.bridgeDates[0]}
                          isPro={isPro}
                          collapsed
                        />
                      </div>

                      <div className="mt-4 pt-3 border-t border-slate-100 flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-[11px] font-semibold ${hasEnoughBalance ? 'text-slate-600' : 'text-red-600'}`}>
                            Solde prévu le {formatShortDateFr(balanceDate)} : {formatFrNumber(projectedBalance)} {oneClickType}
                            {!hasEnoughBalance && ' · Solde insuffisant'}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {additionalCost > 0 ? `-${additionalCost} ${oneClickType}` : 'Déjà dans vos jours posés'}
                          </span>
                        </div>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            disabled={!booked && !hasEnoughBalance}
                            onClick={() => handleOneClickBridge(bridge)}
                            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 ${
                              booked
                                ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                                : 'bg-indigo-600 text-white hover:bg-indigo-700 active:scale-[0.98]'
                            }`}
                          >
                            {booked ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Posé · Retirer</span>
                              </>
                            ) : hasEnoughBalance ? (
                              <>
                                <Zap className="w-3.5 h-3.5" />
                                <span>Poser · {additionalCost} {oneClickType}</span>
                              </>
                            ) : (
                              <span>Solde insuffisant</span>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Section : Analyse complète des 11 jours fériés français 2026 */}
            <section key={`holidays-${activeView}`} id="calendrier" className={`bg-white rounded-2xl border border-slate-200/80 p-5 ${activeView === 'holidays' ? 'view-enter' : 'hidden'}`}>
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-indigo-600" />
                    Jours fériés {selectedYear}
                  </h2>
                </div>
                <label className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-600 shadow-sm">
                  Année
                  <select
                    aria-label="Année des jours fériés"
                    value={selectedYear}
                    onChange={(event) => setSelectedYear(Number(event.target.value))}
                    className="bg-transparent font-extrabold text-indigo-700 focus:outline-none"
                  >
                    {[new Date().getFullYear(), new Date().getFullYear() + 1].map((year) => (
                      <option key={year} value={year}>{year}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="divide-y divide-slate-100">
                {holidaySummary.map((h) => (
                  <div
                    key={h.date}
                    className="py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900">{h.name}</span>
                      <span className="text-slate-500">
                        {h.dayFull} {h.formattedDate} {selectedYear}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${
                          h.status === 'pont_mardi_jeudi'
                            ? 'bg-violet-100 text-violet-700'
                            : h.status === 'viaduc_mercredi'
                            ? 'bg-blue-100 text-blue-700'
                            : h.status === 'weekend_3j'
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                    >
                      {h.status === 'pont_mardi_jeudi'
                        ? 'Pont 4j'
                        : h.status === 'viaduc_mercredi'
                          ? 'Pont 5j'
                          : h.status === 'weekend_3j'
                            ? 'Week-end 3j'
                            : 'Week-end'}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      </main>

      <nav
        aria-label="Navigation principale"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-slate-200 bg-white/95 px-2 pt-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] shadow-[0_-4px_18px_rgba(15,23,42,0.06)] backdrop-blur-md sm:hidden"
      >
        {[
          { id: 'calendar', label: 'Calendrier', icon: Home },
          { id: 'optimizer', label: 'Optimiseur', icon: Zap },
          { id: 'holidays', label: 'Fériés', icon: CalendarDays },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveView(item.id as typeof activeView)}
              data-tour={item.id === 'optimizer' ? 'optimizer' : undefined}
              aria-current={activeView === item.id ? 'page' : undefined}
              className={`flex flex-col items-center gap-1 py-1 text-[10px] font-semibold ${
                activeView === item.id ? 'text-indigo-600' : 'text-slate-500 hover:text-indigo-600'
              }`}
            >
              <Icon className="h-5 w-5" />
              {item.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={openProfileSettings}
          className="flex flex-col items-center gap-1 py-1 text-[10px] font-semibold text-slate-500 hover:text-indigo-600"
        >
          <UserRound className="h-5 w-5" />
          Compte
        </button>
      </nav>

      {/* Modal: Connexion / Inscription Supabase */}
      {(isAuthModalOpen || !user) && (
        <div
          className={`fixed inset-0 z-50 flex justify-center p-4 ${user ? 'items-end bg-slate-900/40 backdrop-blur-xs sm:items-center' : 'items-center overflow-y-auto bg-white'}`}
        >
          <div data-profile-settings className="bg-white w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-3xl p-5 sm:p-6 shadow-xl border border-slate-100 space-y-4">
            <div className="flex justify-between items-center">
              <div className="flex items-center gap-2">
                <Cloud className="w-5 h-5 text-indigo-600" />
                <h3 className="font-extrabold text-slate-900 text-lg">
                  {user ? 'Mon compte' : 'Bienvenue sur CongésZen'}
                </h3>
              </div>
              {user && (
                <button
                  type="button"
                  onClick={() => setIsAuthModalOpen(false)}
                  aria-label="Fermer"
                  className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              )}
            </div>

            {user && (
            <>
            <section className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5 space-y-3">
              <h4 className="flex items-center gap-2 text-xs font-extrabold text-slate-800">
                <UserRound className="h-4 w-4 text-indigo-600" />
                Mon profil
              </h4>
              <label className="block text-xs font-semibold text-slate-600">
                Nom affiché
                <input
                  type="text"
                  maxLength={40}
                  value={profileNameInput}
                  onChange={(event) => setProfileNameInput(event.target.value)}
                  placeholder="Votre prénom"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-sm text-slate-800 focus:outline-indigo-600"
                />
              </label>
              <div>
                <p className="mb-1.5 text-xs font-semibold text-slate-600">Avatar</p>
                <div className="flex flex-wrap gap-2">
                  {ALL_AVATARS.map((avatar) => {
                    const premiumAvatar = PRO_AVATARS.includes(avatar);
                    return (
                    <button
                      key={avatar}
                      type="button"
                      onClick={() => {
                        if (premiumAvatar && !isPro) {
                          openPaywallModal('les avatars exclusifs');
                          return;
                        }
                        void handleSelectAvatar(avatar);
                      }}
                      aria-label={`Choisir l’avatar ${avatar}`}
                      aria-pressed={profile.avatar === avatar}
                      title={premiumAvatar ? `${avatar} · réservé à Pro` : `Choisir l’avatar ${avatar}`}
                      className={`flex h-9 w-9 items-center justify-center rounded-xl border text-lg transition ${
                        profile.avatar === avatar
                          ? 'border-indigo-400 bg-indigo-50'
                          : 'border-slate-200 bg-white hover:bg-slate-100'
                      } relative`}
                    >
                      {avatar}
                      {premiumAvatar && (
                        <Crown className="absolute -right-1 -top-1 h-3 w-3 fill-amber-400 text-amber-600" aria-hidden="true" />
                      )}
                    </button>
                    );
                  })}
                </div>
              </div>
              <label className="block text-xs font-semibold text-slate-600">
                Ville de départ pour la météo
                <input
                  type="text"
                  maxLength={80}
                  value={profileCityInput}
                  onChange={(event) => setProfileCityInput(event.target.value)}
                  placeholder="Ex. Lyon"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-sm text-slate-800 focus:outline-indigo-600"
                />
              </label>
              {!profile.departureCity && (
                <p className="text-[10px] leading-relaxed text-amber-700">
                  Facultatif. Sans ville, les conseils météo et suggestions de région ne seront pas personnalisés.
                </p>
              )}
              {import.meta.env.DEV && (
                <div className="space-y-2 rounded-xl border border-indigo-100 bg-white p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="flex items-center gap-1 text-xs font-extrabold text-slate-800">
                        {isPro ? <Crown className="h-3.5 w-3.5 text-amber-500" /> : null}
                        {isPro ? 'Compte Pro Premium' : 'Compte Gratuit'}
                      </p>
                      <p className="mt-0.5 text-[10px] text-slate-500">{isPro ? 'Accès complet' : 'Accès standard'}</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-label="Basculer entre le compte Gratuit et le compte Pro"
                      aria-checked={isPro}
                      onClick={() => void handleSetProStatus(!isPro)}
                      className={`relative h-6 w-11 shrink-0 rounded-full transition ${
                        isPro ? 'bg-indigo-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${
                          isPro ? 'left-5.5' : 'left-0.5'
                        }`}
                      />
                    </button>
                  </div>
                  <ProTestAccessButton />
                </div>
              )}
              {profileError && (
                <p role="alert" className="rounded-xl bg-red-50 p-2.5 text-xs font-semibold text-red-700">
                  {profileError}
                </p>
              )}
              <button
                type="button"
                disabled={profileSaving}
                onClick={handleSaveProfile}
                className="w-full rounded-xl bg-indigo-600 py-2.5 text-xs font-bold text-white transition hover:bg-indigo-700 disabled:opacity-60"
              >
                {profileSaving ? 'Enregistrement…' : 'Enregistrer le profil'}
              </button>
              <p className="text-[10px] leading-relaxed text-slate-500">
                Nom, avatar et ville enregistrés sur cet appareil{user ? ' et dans les métadonnées de votre compte' : ''}. La météo est fournie par Open-Meteo, sans clé API.
              </p>
            </section>

            <section data-tour="sharing" className="rounded-2xl border border-fuchsia-100 bg-fuchsia-50/50 p-3.5 space-y-3">
              <h4 className="flex items-center gap-2 text-xs font-extrabold text-slate-800">
                <Home className="h-4 w-4 text-fuchsia-600" />
                Partage / Duo
                {!isPro && <Crown className="ml-auto h-3.5 w-3.5 text-amber-500" />}
              </h4>
              {!isPro ? (
                <div className="space-y-2 rounded-xl bg-white p-3">
                  <p className="text-[11px] font-semibold leading-relaxed text-fuchsia-900">
                    Passez Pro pour créer ou rejoindre un partage et accéder à la vue Duo.
                  </p>
                  <button
                    type="button"
                    onClick={() => openPaywallModal('le partage Duo')}
                    className="w-full rounded-xl bg-fuchsia-600 py-2.5 text-xs font-extrabold text-white transition hover:bg-fuchsia-700"
                  >
                    Découvrir Duo Pro
                  </button>
                </div>
              ) : (
                <>
              {duoRelationship?.status === 'accepted' ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-3 rounded-xl border border-fuchsia-100 bg-white p-3">
                    <span className="text-2xl" aria-hidden="true">{duoRelationship.partnerAvatar}</span>
                    <div>
                      <p className="text-xs font-extrabold text-slate-800">
                        Calendrier lié à {duoRelationship.partnerName}
                      </p>
                      <p className="mt-0.5 text-[10px] text-slate-500">
                        Les dates, types, soldes et demi-journées posés sont partagés. Les libellés restent privés.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={duoBusy}
                    onClick={() => void handleRefreshDuo()}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-fuchsia-100 bg-white py-2 text-xs font-bold text-fuchsia-700 transition hover:bg-fuchsia-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Actualiser le calendrier partagé
                  </button>
                  <button
                    type="button"
                    disabled={duoBusy}
                    onClick={() => void handleEnableDuoPush()}
                    className="w-full rounded-xl border border-indigo-100 bg-white py-2 text-xs font-bold text-indigo-700 transition hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Activer les notifications Duo
                  </button>
                  <button
                    type="button"
                    disabled={duoBusy}
                    onClick={handleUnlinkDuo}
                    className="w-full rounded-xl border border-red-200 bg-white py-2 text-xs font-bold text-red-600 transition hover:bg-red-50 disabled:opacity-50"
                  >
                    Délier les comptes
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {!user && (
                    <p className="rounded-xl bg-amber-50 p-2.5 text-[11px] font-semibold text-amber-800">
                      Connectez-vous à votre compte pour créer ou rejoindre un partage.
                    </p>
                  )}
                  {duoRelationship?.status === 'pending' && duoRelationship.inviteCode && (
                    <div className="rounded-xl border border-fuchsia-100 bg-white p-3">
                      <p className="text-[10px] font-semibold text-slate-500">Votre code d’invitation</p>
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <code className="text-sm font-extrabold tracking-wide text-fuchsia-700">
                          {duoRelationship.inviteCode}
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopyDuoCode(duoRelationship.inviteCode!)}
                          aria-label="Copier le code d’invitation"
                          className="rounded-lg bg-fuchsia-50 p-2 text-fuchsia-700 transition hover:bg-fuchsia-100"
                        >
                          <Copy className="h-4 w-4" />
                        </button>
                      </div>
                      <p className="mt-1 text-[10px] text-slate-500">
                        Partagez ce code avec votre conjoint ou ami. Il pourra le saisir dans son compte.
                      </p>
                    </div>
                  )}
                  {!duoRelationship && (
                    <button
                      type="button"
                      disabled={!user || duoBusy}
                      onClick={() => void handleCreateDuoInvitation()}
                      className="w-full rounded-xl bg-fuchsia-600 py-2.5 text-xs font-extrabold text-white transition hover:bg-fuchsia-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {duoBusy ? 'Création…' : 'Générer un code d’invitation'}
                    </button>
                  )}
                  {user && (
                    <form onSubmit={handleAcceptDuoInvitation} className="space-y-2">
                      <label className="block text-[11px] font-semibold text-slate-600">
                        Saisir le code reçu
                        <input
                          type="text"
                          autoCapitalize="characters"
                          maxLength={13}
                          value={duoInviteInput}
                          onChange={(event) => setDuoInviteInput(event.target.value.toUpperCase())}
                          placeholder="ZEN-88A2"
                          disabled={duoBusy}
                          className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-sm font-bold tracking-wide text-slate-800 placeholder:font-medium placeholder:tracking-normal"
                        />
                      </label>
                      <button
                        type="submit"
                        disabled={duoBusy || !duoInviteInput.trim()}
                        className="w-full rounded-xl border border-fuchsia-200 bg-white py-2.5 text-xs font-extrabold text-fuchsia-700 transition hover:bg-fuchsia-50 disabled:opacity-50"
                      >
                        {duoBusy ? 'Connexion…' : 'Rejoindre ce partage'}
                      </button>
                    </form>
                  )}
                  <p className="text-[10px] leading-relaxed text-slate-500">
                    Le partage est révocable à tout moment. Les soldes sont réservés à la vue Duo Pro ; les emails et libellés de congé ne sont jamais transmis.
                  </p>
                </div>
              )}
              {duoError && (
                <p role="alert" className="rounded-xl bg-red-50 p-2.5 text-[11px] font-semibold text-red-700">
                  {duoError}
                </p>
              )}
                </>
              )}
            </section>

            <section className="rounded-2xl border border-violet-100 bg-violet-50/50 p-3.5 space-y-3">
              <h4 className="flex items-center gap-2 text-xs font-extrabold text-slate-800">
                <UsersRound className="h-4 w-4 text-violet-600" />
                Plannings de groupe
                {!isPro && <Crown className="ml-auto h-3.5 w-3.5 text-amber-500" />}
              </h4>
              {!isPro ? (
                <div className="space-y-2 rounded-xl bg-white p-2.5">
                  <p className="text-[11px] font-semibold text-violet-800">
                    Passez Pro pour créer des groupes personnalisés, inviter des membres et filtrer leur calendrier.
                  </p>
                  <button
                    type="button"
                    onClick={() => openPaywallModal('la gestion des groupes')}
                    className="w-full rounded-xl bg-violet-600 py-2 text-[11px] font-extrabold text-white transition hover:bg-violet-700"
                  >
                    Débloquer les groupes Pro
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      maxLength={60}
                      value={groupNameInput}
                      onChange={(event) => setGroupNameInput(event.target.value)}
                      placeholder="Nom du groupe (Famille, Amis…)"
                      aria-label="Nom du nouveau groupe"
                      className="min-w-0 flex-1 rounded-xl border border-violet-100 bg-white p-2.5 text-xs text-slate-800"
                    />
                    <button
                      type="button"
                      disabled={groupBusy || !groupNameInput.trim()}
                      onClick={() => void handleCreateCalendarGroup()}
                      className="shrink-0 rounded-xl bg-violet-600 px-3 py-2 text-[11px] font-bold text-white disabled:opacity-50"
                    >
                      Créer
                    </button>
                  </div>
                  {calendarGroups.length > 0 && (
                    <>
                      <label className="block text-[10px] font-semibold text-slate-600">
                        Groupe sélectionné
                        <select
                          value={selectedGroupId}
                          onChange={(event) => setSelectedGroupId(event.target.value)}
                          className="mt-1 w-full rounded-lg border border-violet-100 bg-white px-2 py-2 text-xs"
                        >
                          {calendarGroups.map((group) => (
                            <option key={group.id} value={group.id}>{group.name}</option>
                          ))}
                        </select>
                      </label>
                      {calendarGroups.some((group) => group.id === selectedGroupId && group.ownerId === user?.id) && (
                        <button
                          type="button"
                          disabled={groupBusy}
                          onClick={() => void handleCreateCalendarGroupInvitation()}
                          className="w-full rounded-xl border border-violet-200 bg-white py-2 text-xs font-bold text-violet-700 disabled:opacity-50"
                        >
                          Créer un code pour inviter des membres
                        </button>
                      )}
                    </>
                  )}
                  {groupInviteCode && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-violet-100 bg-white p-2.5">
                      <code className="break-all text-[10px] font-extrabold text-violet-800">{groupInviteCode}</code>
                      <button
                        type="button"
                        onClick={() => void handleCopyCalendarGroupCode()}
                        aria-label="Copier le code du groupe"
                        className="rounded-lg bg-violet-50 p-2 text-violet-700"
                      >
                        <Copy className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                  <form onSubmit={handleAcceptCalendarGroupInvitation} className="flex gap-2">
                    <input
                      type="text"
                      maxLength={24}
                      value={groupInviteInput}
                      onChange={(event) => setGroupInviteInput(event.target.value.toUpperCase())}
                      placeholder="ZEN-GRP-AB12CD34"
                      aria-label="Code d’invitation au groupe"
                      className="min-w-0 flex-1 rounded-xl border border-violet-100 bg-white p-2.5 text-xs tracking-wide text-slate-800"
                    />
                    <button
                      type="submit"
                      disabled={groupBusy || !groupInviteInput.trim()}
                      className="shrink-0 rounded-xl border border-violet-200 bg-white px-3 py-2 text-[11px] font-bold text-violet-700 disabled:opacity-50"
                    >
                      Rejoindre
                    </button>
                  </form>
                </>
              )}
              {groupError && (
                <p role="alert" className="rounded-xl bg-red-50 p-2.5 text-[10px] font-semibold text-red-700">
                  {groupError}
                </p>
              )}
            </section>

            <section data-personalization-settings className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5 space-y-3">
              <h4 className="flex items-center gap-2 text-xs font-extrabold text-slate-800">
                <Palette className="h-4 w-4 text-indigo-600" />
                Personnalisation
              </h4>
              <div className="grid grid-cols-3 gap-2">
                {themeOptions.map((option) => {
                  const Icon = option.icon;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => {
                        if (option.premium && !isPro) {
                          openPaywallModal(`le thème ${option.label}`);
                          return;
                        }
                        void handleSavePersonalization({ ...personalization, theme: option.value });
                      }}
                      aria-pressed={personalization.theme === option.value}
                      title={option.premium && !isPro ? 'Thème réservé à Pro' : option.label}
                      className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2 text-[10px] font-bold transition ${
                        personalization.theme === option.value
                          ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span className="flex items-center gap-1">
                        {option.label}
                        {option.premium && <Crown className="h-3 w-3 fill-amber-400 text-amber-600" />}
                      </span>
                    </button>
                  );
                })}
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                <Type className="h-4 w-4 text-indigo-600" />
                Police
                <select
                  value={personalization.font}
                  onChange={(event) => {
                    const selectedFont = fontOptions.find((option) => option.value === event.target.value);
                    if (!selectedFont) return;
                    if (selectedFont.premium && !isPro) {
                      openPaywallModal(`la police ${selectedFont.label}`);
                      return;
                    }
                    void handleSavePersonalization({ ...personalization, font: selectedFont.value });
                  }}
                  className="ml-auto rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700"
                >
                  {fontOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}{option.premium ? ' · Pro' : ''}
                    </option>
                  ))}
                </select>
              </label>
            </section>
            </>
            )}

            {user ? (
              <div className="space-y-4">
                <div className="bg-indigo-50 border border-indigo-100 rounded-2xl p-4 text-xs text-indigo-950 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold">Sauvegarde auto activée ✓</p>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[9px] font-black uppercase tracking-[0.12em] ${
                        isPro
                          ? 'bg-amber-400 text-amber-950'
                          : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {isPro ? <Crown className="h-2.5 w-2.5" /> : null}
                      {isPro ? 'Pro' : 'Gratuit'}
                    </span>
                  </div>
                  <p className="font-semibold text-indigo-700 break-all">{user.email}</p>
                  <p className="text-[11px] text-slate-500 pt-1">
                    Vos {leaves.length} jours posés et vos soldes ({formatFrNumber(cpRemaining)} CP · {formatFrNumber(rttRemaining)} RTT) sont synchronisés automatiquement dans le cloud.
                  </p>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      syncFromCloud(user.id, true);
                      showToast('Synchronisation forcée.');
                    }}
                    className="w-1/2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2.5 rounded-xl transition cursor-pointer text-xs flex items-center justify-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Re-synchroniser</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="w-1/2 bg-red-50 hover:bg-red-100 text-red-600 font-bold py-2.5 rounded-xl transition cursor-pointer text-xs flex items-center justify-center gap-1.5"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Déconnexion</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3.5">
                <p className="text-xs leading-relaxed text-slate-600">
                  Connectez-vous ou créez un compte pour accéder à votre calendrier et retrouver vos données sur vos appareils.
                </p>
                <div className="flex p-1 bg-slate-100 rounded-xl text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('login');
                      setAuthError(null);
                      setAuthSuccess(null);
                    }}
                    className={`w-1/2 py-1.5 rounded-lg transition cursor-pointer ${
                      authMode === 'login'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    Se connecter
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('signup');
                      setAuthError(null);
                      setAuthSuccess(null);
                    }}
                    className={`w-1/2 py-1.5 rounded-lg transition cursor-pointer ${
                      authMode === 'signup'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    Créer un compte
                  </button>
                </div>

                <button
                  type="button"
                  disabled={authSubmitting}
                  onClick={() => void handleGoogleSignIn()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-3 text-sm font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                >
                  <span aria-hidden="true" className="text-base font-extrabold text-blue-600">G</span>
                  Continuer avec Google
                </button>

                <div className="flex items-center gap-3 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  <span className="h-px flex-1 bg-slate-200" />
                  ou par email
                  <span className="h-px flex-1 bg-slate-200" />
                </div>

                <form onSubmit={handleAuthSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Adresse email
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="julien@exemple.com"
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm font-medium focus:outline-indigo-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Mot de passe
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="••••••••"
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm font-medium focus:outline-indigo-600"
                  />
                </div>

                {authError && (
                  <div className="p-3 bg-red-50 text-red-700 text-xs font-semibold rounded-xl border border-red-200">
                    {authError}
                  </div>
                )}

                {authSuccess && (
                  <div className="p-3 bg-emerald-50 text-emerald-800 text-xs font-semibold rounded-xl border border-emerald-200">
                    {authSuccess}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="w-full bg-indigo-600 text-white font-bold py-3 rounded-xl hover:bg-indigo-700 transition cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2 text-sm"
                >
                  {authSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Chargement...</span>
                    </>
                  ) : authMode === 'login' ? (
                    <span>Se connecter</span>
                  ) : (
                    <span>Créer mon compte</span>
                  )}
                </button>
                </form>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: Modifier les soldes de départ (CP et RTT) */}
      {isQuotaModalOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-4 z-50">
          <div className="bg-white w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-3xl p-5 sm:p-6 shadow-xl border border-slate-100 space-y-4">
            <div className="flex justify-between items-center">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-5 h-5 text-indigo-600" />
                <h3 className="font-extrabold text-slate-900 text-lg">
                  Soldes de départ {selectedYear}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsQuotaModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-500 leading-relaxed">
              Période CP active : du {formatShortDateFr(activeQuotaPeriod.start)} {activeQuotaPeriod.start.slice(0, 4)} au {formatShortDateFr(activeQuotaPeriod.end)} {activeQuotaPeriod.end.slice(0, 4)}. {formatFrNumber(cpUsed)} CP posés sur la période et {formatFrNumber(rttUsed)} RTT enregistrés depuis la date du solde de référence sont déduits.
            </p>

            <form onSubmit={handleSaveQuotas} className="space-y-3.5">
              <fieldset className="grid grid-cols-2 gap-2">
                <legend className="block text-xs font-bold text-slate-600 mb-1">
                  Période de validité annuelle
                </legend>
                <label className="text-[11px] font-semibold text-slate-600">
                  Du
                  <input
                    type="date"
                    value={quotaPeriodStartInput}
                    onChange={(event) => {
                      const start = event.target.value;
                      setQuotaPeriodStartInput(start);
                      if (quotaPeriodEndInput < start) setQuotaPeriodEndInput(start);
                    }}
                    required
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs font-semibold text-slate-800 focus:outline-indigo-600"
                  />
                </label>
                <label className="text-[11px] font-semibold text-slate-600">
                  Au
                  <input
                    type="date"
                    min={quotaPeriodStartInput}
                    value={quotaPeriodEndInput}
                    onChange={(event) => setQuotaPeriodEndInput(event.target.value)}
                    required
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs font-semibold text-slate-800 focus:outline-indigo-600"
                  />
                </label>
                <p className="col-span-2 text-[11px] leading-relaxed text-slate-500">
                  Ces dates se répètent chaque année. Exemple : du 1er juin au 31 mai. Les congés rétroactifs compris dans la période sont aussi décomptés.
                </p>
              </fieldset>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Solde initial Congés Payés (CP)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="120"
                  autoFocus={quotaFocusField === 'cp'}
                  value={quotaCpInput}
                  onChange={(e) => setQuotaCpInput(e.target.value)}
                  required
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm font-bold text-slate-900 focus:outline-indigo-600 font-mono-tabular"
                />
              </div>

              <fieldset className="space-y-2">
                <legend className="block text-xs font-bold text-slate-600 mb-1">
                  Acquisition des RTT
                </legend>
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setQuotaRttModeInput('fixed')}
                    aria-pressed={quotaRttModeInput === 'fixed'}
                    className={`rounded-lg py-2 text-xs font-bold transition ${
                      quotaRttModeInput === 'fixed' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    Nombre fixe annuel
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuotaRttModeInput('monthly')}
                    aria-pressed={quotaRttModeInput === 'monthly'}
                    className={`rounded-lg py-2 text-xs font-bold transition ${
                      quotaRttModeInput === 'monthly' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    Acquisition mensuelle
                  </button>
                </div>
                {quotaRttModeInput === 'monthly' ? (
                  <div className="space-y-3">
                    <label className="block text-xs font-semibold text-slate-600">
                      RTT acquis par mois
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max="120"
                        value={quotaMonthlyRttInput}
                        onChange={(event) => setQuotaMonthlyRttInput(event.target.value)}
                        required
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm font-bold text-indigo-700 focus:outline-indigo-600"
                      />
                    </label>

                    <div className="grid grid-cols-2 gap-2">
                      <label className="text-xs font-semibold text-slate-600">
                        Solde RTT actuel
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={quotaRttBalanceInput}
                          onChange={(event) => setQuotaRttBalanceInput(event.target.value)}
                          required
                          className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm font-bold text-indigo-700 focus:outline-indigo-600"
                        />
                      </label>
                      <label className="text-xs font-semibold text-slate-600">
                        Solde connu au
                        <input
                          type="date"
                          value={quotaRttBalanceDateInput}
                          max={todayStr}
                          onChange={(event) => setQuotaRttBalanceDateInput(event.target.value)}
                          required
                          className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs font-semibold text-slate-700 focus:outline-indigo-600"
                        />
                      </label>
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-500">
                      Le solde saisi inclut vos RTT déjà cumulés. Les acquisitions ajoutées après cette date sont plafonnées et les RTT posés ensuite sont déduits, même s&apos;ils sont rétroactifs.
                    </p>

                    <div className="rounded-xl border border-slate-200 p-3">
                      <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                        <input
                          type="checkbox"
                          checked={quotaRttHasMax}
                          onChange={(event) => setQuotaRttHasMax(event.target.checked)}
                          className="h-4 w-4 accent-indigo-600"
                        />
                        Définir un plafond de cumul
                      </label>
                      {quotaRttHasMax && (
                        <label className="mt-2 block text-xs font-semibold text-slate-600">
                          Plafond maximum (RTT)
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            max="120"
                            value={quotaRttMaxInput}
                            onChange={(event) => setQuotaRttMaxInput(event.target.value)}
                            required
                            className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm font-bold text-indigo-700 focus:outline-indigo-600"
                          />
                        </label>
                      )}
                    </div>
                    {quotaRttHasMax && Number(quotaRttMaxInput) > 0 && (
                      <p className="rounded-xl bg-amber-50 p-3 text-[11px] font-semibold leading-relaxed text-amber-800">
                        Une alerte s&apos;affichera à partir de 80 % du plafond pour vous aider à poser vos RTT avant d&apos;en perdre.
                      </p>
                    )}
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">
                      Solde annuel fixe RTT
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="120"
                      value={quotaRttInput}
                      onChange={(event) => setQuotaRttInput(event.target.value)}
                      required
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm font-bold text-indigo-600 focus:outline-indigo-600"
                    />
                  </div>
                )}
              </fieldset>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setIsQuotaModalOpen(false)}
                  className="w-1/2 bg-slate-100 text-slate-600 font-bold py-3 rounded-xl hover:bg-slate-200 transition cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="w-1/2 bg-indigo-600 text-white font-bold py-3 rounded-xl hover:bg-indigo-700 transition cursor-pointer"
                >
                  Enregistrer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Poser un jour off manuellement */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-4 z-50">
          <div className="bg-white w-full max-w-sm rounded-3xl p-6 shadow-xl border border-slate-100 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="font-extrabold text-slate-900 text-lg">Nouveau jour off</h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleManualSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Type de congé
                </label>
                <select
                  value={formType}
                  onChange={(e) => setFormType(e.target.value as 'CP' | 'RTT')}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm font-medium focus:outline-indigo-600"
                >
                  <option value="CP">Congé Payé (CP)</option>
                  <option value="RTT">RTT</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Du
                <input
                  type="date"
                  value={formDate}
                          min={activeQuotaPeriod.start}
                  max={formEndDate}
                  onChange={(e) => {
                    setFormDate(e.target.value);
                    if (formEndDate < e.target.value) setFormEndDate(e.target.value);
                    if (formDayPart !== 'full') setFormDayPart('full');
                  }}
                  required
                  className="mt-1 w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs font-medium focus:outline-indigo-600"
                />
                </label>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Au
                <input
                  type="date"
                  value={formEndDate}
                  min={formDate}
                  max={activeQuotaPeriod.end}
                  onChange={(e) => {
                    setFormEndDate(e.target.value);
                    if (formDayPart !== 'full') setFormDayPart('full');
                  }}
                  required
                  className="mt-1 w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs font-medium focus:outline-indigo-600"
                />
                </label>
              </div>

              {formDate === formEndDate && (
                <fieldset>
                  <legend className="mb-1.5 block text-xs font-bold text-slate-600">
                    Durée sur cette date
                  </legend>
                  <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
                    {[
                      { value: 'full', label: 'Journée', days: 1 },
                      { value: 'morning', label: 'Matin', days: 0.5 },
                      { value: 'afternoon', label: 'Après-midi', days: 0.5 },
                    ].map((part) => (
                      <button
                        key={part.value}
                        type="button"
                        aria-pressed={formDayPart === part.value}
                        onClick={() => setFormDayPart(part.value as typeof formDayPart)}
                        className={`rounded-lg px-1.5 py-2 text-[11px] font-bold transition ${
                          formDayPart === part.value
                            ? 'bg-white text-indigo-700 shadow-xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {part.label}
                        <span className="ml-1 opacity-70">{formatFrNumber(part.days)} j</span>
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}

              <p className="text-[11px] leading-relaxed text-slate-500">
                {formDayPart === 'full'
                  ? 'Les jours ouvrés de la plage seront ajoutés. Week-ends, jours fériés et dates déjà posées ne sont pas débités.'
                  : 'La demi-journée choisie sera débitée à hauteur de 0,5 jour.'}
              </p>
              {leaveRangePreview && (
                <div
                  aria-live="polite"
                  className="rounded-xl border border-indigo-100 bg-indigo-50/70 px-3 py-2.5 text-xs text-indigo-900"
                >
                  <p className="font-bold">
                    {formatFrNumber(leaveRangePreview.dates.length * (formDayPart === 'full' ? 1 : 0.5))} jour{leaveRangePreview.dates.length * (formDayPart === 'full' ? 1 : 0.5) === 1 ? '' : 's'} de {formType} seront débités du solde.
                  </p>
                  {(leaveRangePreview.holidaysSkipped > 0 ||
                    leaveRangePreview.weekendsSkipped > 0 ||
                    leaveRangePreview.existingSkipped > 0) && (
                    <p className="mt-1 text-[11px] text-indigo-700">
                      Ignorés : {leaveRangePreview.holidaysSkipped} férié{leaveRangePreview.holidaysSkipped === 1 ? '' : 's'}, {leaveRangePreview.weekendsSkipped} week-end{leaveRangePreview.weekendsSkipped === 1 ? '' : 's'} et {leaveRangePreview.existingSkipped} déjà posé{leaveRangePreview.existingSkipped === 1 ? '' : 's'}.
                    </p>
                  )}
                </div>
              )}
              <EscapadesPanel date={formDate} isPro={isPro} collapsed />

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Note (optionnel)
                </label>
                <input
                  type="text"
                  placeholder="Ex: Pont de l'Ascension, Vacances d'été..."
                  value={formLabel}
                  onChange={(e) => setFormLabel(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm font-medium focus:outline-indigo-600"
                />
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="w-1/2 bg-slate-100 text-slate-600 font-bold py-3 rounded-xl hover:bg-slate-200 transition cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="w-1/2 bg-indigo-600 text-white font-bold py-3 rounded-xl hover:bg-indigo-700 transition cursor-pointer"
                >
                  Valider
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedDayActionDate && (
        <DayActionModal
          date={selectedDayActionDate}
          leaves={leaves.filter((leave) => leave.date === selectedDayActionDate)}
          isPro={isPro}
          onClose={() => setSelectedDayActionDate(null)}
          onRemove={(leaveId) => {
            setSelectedDayActionDate(null);
            void handleDeleteLeave(leaveId);
          }}
          onWeather={() => {
            setSelectedDayActionDate(null);
            setSelectedWeatherDate(selectedDayActionDate);
          }}
          onEscape={() => {
            const date = selectedDayActionDate;
            setSelectedDayActionDate(null);
            setSelectedYear(Number(date.slice(0, 4)));
            setSelectedEscapadeDate(date);
            setActiveView('optimizer');
            window.setTimeout(() => {
              document.getElementById('optimiseur')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 0);
          }}
          onUpgrade={(feature) => {
            setSelectedDayActionDate(null);
            openPaywallModal(feature);
          }}
        />
      )}

      {selectedWeatherDate && (
        <DayWeatherModal
          date={selectedWeatherDate}
          forecast={weatherForecasts[selectedWeatherDate]}
          onClose={() => setSelectedWeatherDate(null)}
        />
      )}

      <PaywallModal
        isOpen={paywallFeature !== null}
        feature={paywallFeature ?? ''}
        onClose={() => setPaywallFeature(null)}
        onSignIn={() => {
          setPaywallFeature(null);
          setIsAuthModalOpen(true);
        }}
        onActivated={() => showToast('Paiement confirmé : CongésZen Pro est activé.')}
      />

      {user && !hasCompletedOnboarding && (
        <OnboardingWizard initialCity={onboardingInitialCity} onComplete={handleCompleteOnboarding} />
      )}
      {user && hasCompletedOnboarding && isAppTourOpen && (
        <AppTour onStepChange={handleTourStepChange} onComplete={handleCompleteAppTour} />
      )}

      {isPro && (
        <section className="print-export" aria-hidden="true">
          <div className="print-heading">
            <div>
              <p className="print-brand">CongésZen</p>
              <h1>
                {calendarViewMode === 'duo'
                  ? `Calendrier partagé ${selectedYear}`
                  : calendarViewMode === 'partner'
                    ? `Calendrier de ${partnerCalendar?.partnerName ?? 'mon partenaire'} ${selectedYear}`
                    : `Calendrier des congés ${selectedYear}`}
              </h1>
              {profile.name.trim() && <p>{profile.name.trim()}</p>}
            </div>
            <p className="print-summary">
              {calendarViewMode === 'duo' && printPartnerVisible
                ? `Moi ${selectedYearLeaves.reduce((total, leave) => total + leave.days, 0).toLocaleString('fr-FR')} j · ${partnerCalendar?.partnerName ?? 'Partenaire'} ${printPartnerLeaves.reduce((total, leave) => total + leave.days, 0).toLocaleString('fr-FR')} j`
                : calendarViewMode === 'partner'
                  ? `${printPartnerLeaves.length} congé${printPartnerLeaves.length > 1 ? 's' : ''} · ${printPartnerLeaves.reduce((total, leave) => total + leave.days, 0).toLocaleString('fr-FR')} jour(s)`
                  : `${selectedYearLeaves.length} congé${selectedYearLeaves.length > 1 ? 's' : ''} · ${selectedYearLeaves.reduce((total, leave) => total + leave.days, 0).toLocaleString('fr-FR')} jour(s)`}
            </p>
          </div>
          <div className="print-legends">
            <span><b className="print-cp">CP</b> Congés payés</span>
            <span><b className="print-rtt">RTT</b> RTT</span>
            {calendarViewMode === 'duo' && printPartnerVisible && (
              <span>Moi / {partnerCalendar?.partnerName ?? 'Partenaire'} : nom affiché dans chaque badge</span>
            )}
          </div>
          <div className="print-months">
            {Array.from({ length: 12 }, (_, month) => {
              const monthName = new Intl.DateTimeFormat('fr-FR', { month: 'long' }).format(new Date(selectedYear, month, 1));
              const daysInMonth = new Date(selectedYear, month + 1, 0).getDate();
              const mondayOffset = (new Date(selectedYear, month, 1).getDay() + 6) % 7;
              return (
                <div className="print-month" key={month}>
                  <h2>{monthName} {selectedYear}</h2>
                  <div className="print-weekdays">
                    {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((day, index) => <b key={`${day}-${index}`}>{day}</b>)}
                  </div>
                  <div className="print-days">
                    {Array.from({ length: mondayOffset }, (_, index) => <span key={`empty-${index}`} />)}
                    {Array.from({ length: daysInMonth }, (_, index) => {
                      const day = index + 1;
                      const isoDate = `${selectedYear}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                      const ownDayLeaves = calendarViewMode === 'partner'
                        ? []
                        : selectedYearLeaves.filter((leave) => leave.date === isoDate);
                      const partnerDayLeaves = printPartnerVisible
                        ? printPartnerLeaves.filter((leave) => leave.date === isoDate)
                        : [];
                      const displayedDayLeaves = calendarViewMode === 'partner'
                        ? partnerDayLeaves
                        : ownDayLeaves;
                      const hasDayLeaves = calendarViewMode === 'duo'
                        ? ownDayLeaves.length > 0 || partnerDayLeaves.length > 0
                        : displayedDayLeaves.length > 0;
                      return (
                        <span className={hasDayLeaves ? 'print-leave' : ''} key={day}>
                          <b className="print-day-number">{day}</b>
                          {calendarViewMode === 'duo'
                            ? (
                              <>
                                {ownDayLeaves.map((leave) => (
                                  <small className={`print-leave-badge print-leave-badge-${leave.type}`} key={leave.id}>
                                    Moi {leave.type}{leave.days === 0.5 ? ' ½' : ''}
                                  </small>
                                ))}
                                {partnerDayLeaves.map((leave, leaveIndex) => (
                                  <small
                                    className={`print-leave-badge print-leave-badge-${leave.type} print-leave-badge-partner`}
                                    key={`${leave.date}-${leaveIndex}`}
                                  >
                                    {partnerCalendar?.partnerName.trim().slice(0, 1).toLocaleUpperCase('fr-FR') ?? 'P'} {leave.type}{leave.days === 0.5 ? ' ½' : ''}
                                  </small>
                                ))}
                              </>
                            )
                            : displayedDayLeaves.map((leave, leaveIndex) => (
                              <small
                                className={`print-leave-badge print-leave-badge-${leave.type}`}
                                key={calendarViewMode === 'partner'
                                  ? `${leave.date}-${leaveIndex}`
                                  : (leave as LeaveItem).id}
                              >
                                {leave.type}{leave.days === 0.5 ? ' ½' : ''}
                              </small>
                            ))}
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

    </div>
  );
}
