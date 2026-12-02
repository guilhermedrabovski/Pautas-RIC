import React, { useState, useEffect, useMemo } from 'react';
import {
  collection,
  query,
  orderBy,
  onSnapshot,
  addDoc,
  updateDoc,
  doc,
  getDocs,
  deleteDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth, UserData } from '../contexts/AuthContext';
import { confirmAction } from '../lib/confirmHelper';
import {
  Plus,
  Flame,
  Eye,
  Clock,
  Search,
  UserCheck,
  UserX,
  MessageSquarePlus,
  ChevronDown,
  ChevronUp,
  Archive,
  RotateCcw,
  Trash2,
  Edit3,
  Check,
  X,
  Phone,
  Link as LinkIcon,
  History,
  FileText,
  Scale,
  Copy,
  ExternalLink,
  Lock,
  AlertCircle,
  Compass,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { getDisplayNames } from '../lib/userUtils';
import { LegalProcess } from '../types/legalProcess';

type StoryTemperature = 'quente' | 'acompanhando' | 'aguardando';
type FilterTab = 'all' | 'mine' | 'unassigned' | 'hot';

interface Pendency {
  id: string;
  text: string;
  completed: boolean;
}

interface PhoneContact {
  id: string;
  name: string;
  number: string;
}

interface ExternalLinkItem {
  id: string;
  title: string;
  url: string;
}

interface StoryLog {
  id: string;
  text: string;
  date: string;
  userId: string;
}

interface RepercussionStory {
  id: string;
  title: string;
  description: string;
  nextStep?: string;
  temperature?: StoryTemperature;
  responsibleId: string;
  responsibleIds?: string[];
  status: 'active' | 'archived';
  pendencies?: Pendency[];
  phones?: PhoneContact[];
  links?: ExternalLinkItem[];
  logs?: StoryLog[];
  createdAt?: any;
  updatedAt?: number;
}

const TEMP_CONFIG: Record<
  StoryTemperature,
  { label: string; short: string; badgeClass: string; dotClass: string; order: number }
> = {
  quente: {
    label: 'Quente',
    short: 'Quente',
    badgeClass: 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100',
    dotClass: 'bg-red-500',
    order: 0,
  },
  acompanhando: {
    label: 'Acompanhando',
    short: 'Seguindo',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100',
    dotClass: 'bg-blue-500',
    order: 1,
  },
  aguardando: {
    label: 'Aguardando',
    short: 'Aguardando',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100',
    dotClass: 'bg-amber-500',
    order: 2,
  },
};

const TEMP_CYCLE: StoryTemperature[] = ['quente', 'acompanhando', 'aguardando'];

function getTimestampMs(story: RepercussionStory): number {
  if (typeof story.updatedAt === 'number' && story.updatedAt > 0) return story.updatedAt;
  if (story.logs && story.logs.length > 0) {
    const lastLog = story.logs[story.logs.length - 1];
    const parsed = Date.parse(lastLog.date);
    if (!Number.isNaN(parsed)) return parsed;
  }
  if (story.createdAt?.toMillis) return story.createdAt.toMillis();
  if (typeof story.createdAt === 'number') return story.createdAt;
  return Date.now();
}

function formatFreshness(ms: number): { label: string; isStale: boolean } {
  const diffMs = Math.max(0, Date.now() - ms);
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return { label: 'Hoje', isStale: false };
  if (diffDays === 1) return { label: 'Ontem', isStale: false };
  return { label: `há ${diffDays}d`, isStale: diffDays >= 5 };
}

function getPrimaryResponsibleId(story: RepercussionStory): string {
  if (Array.isArray(story.responsibleIds) && story.responsibleIds.length > 0) {
    return story.responsibleIds[0] || '';
  }
  return story.responsibleId || '';
}

function getAllResponsibleIds(story: RepercussionStory): string[] {
  const ids = new Set<string>();
  if (story.responsibleId) ids.add(story.responsibleId);
  if (Array.isArray(story.responsibleIds)) {
    story.responsibleIds.forEach((id) => {
      if (id) ids.add(id);
    });
  }
  return Array.from(ids);
}

export default function Stories() {
  const { userData } = useAuth();
  const [stories, setStories] = useState<RepercussionStory[]>([]);
  const [users, setUsers] = useState<UserData[]>([]);
  const [allProcesses, setAllProcesses] = useState<LegalProcess[]>([]);
  const [loading, setLoading] = useState(true);

  // Quick 1-line add bar
  const [quickTitle, setQuickTitle] = useState('');
  const [quickNextStep, setQuickNextStep] = useState('');
  const [quickResponsible, setQuickResponsible] = useState<string>('');
  const [quickTemp, setQuickTemp] = useState<StoryTemperature>('acompanhando');
  const [isCreating, setIsCreating] = useState(false);

  // Filters & search
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [pauteiroFilter, setPauteiroFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  // Expanded details & inline quick note state
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [quickNoteOpenId, setQuickNoteOpenId] = useState<string | null>(null);
  const [quickNoteText, setQuickNoteText] = useState('');
  const [newItems, setNewItems] = useState<Record<string, string>>({});

  const canEdit = Boolean(
    userData && ['admin', 'editor', 'pauteiro', 'pauteira'].includes(userData.role)
  );
  const isAdmin = userData?.role === 'admin';
  const displayNames = useMemo(() => getDisplayNames(users), [users]);

  // Pauteiros / Editors / Admins eligible to own topics
  const pauteiros = useMemo(
    () =>
      users
        .filter((u) => ['admin', 'pauteiro', 'pauteira', 'editor'].includes(u.role))
        .sort((a, b) => (displayNames[a.uid] || a.name || '').localeCompare(displayNames[b.uid] || b.name || '')),
    [users, displayNames]
  );

  useEffect(() => {
    getDocs(collection(db, 'users'))
      .then((snap) => {
        setUsers(
          snap.docs
            .map((d) => ({ uid: d.id, ...d.data() } as UserData))
            .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
        );
      })
      .catch((err) => console.warn('Erro ao carregar usuários:', err));
  }, []);

  useEffect(() => {
    const q = query(collection(db, 'stories'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() } as RepercussionStory));
        setStories(docs);
        setLoading(false);
      },
      (error) => {
        console.error(error);
        toast.error('Erro ao carregar assuntos: ' + error.message);
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    const qProc = query(collection(db, 'legal_processes'), orderBy('createdAt', 'desc'));
    const unsubProc = onSnapshot(
      qProc,
      (snap) => {
        setAllProcesses(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<LegalProcess, 'id'>),
          }))
        );
      },
      (err) => console.warn('Erro ao carregar processos:', err)
    );
    return () => unsubProc();
  }, []);

  const handleQuickCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return toast.error('Sem permissão para criar assuntos.');
    if (!quickTitle.trim()) return toast.error('Digite o assunto que vale acompanhar.');
    if (!userData?.uid) return toast.error('Usuário não carregado.');

    setIsCreating(true);
    try {
      const respId = quickResponsible || '';
      const trimmedStep = quickNextStep.trim();
      await addDoc(collection(db, 'stories'), {
        title: quickTitle.trim(),
        description: trimmedStep,
        nextStep: trimmedStep,
        temperature: quickTemp,
        responsibleId: respId,
        responsibleIds: respId ? [respId] : [],
        status: 'active',
        pendencies: [],
        phones: [],
        links: [],
        logs: trimmedStep
          ? [
              {
                id: crypto.randomUUID(),
                text: trimmedStep,
                date: new Date().toISOString(),
                userId: userData.uid,
              },
            ]
          : [],
        createdAt: serverTimestamp(),
        updatedAt: Date.now(),
      });
      toast.success('Assunto adicionado ao radar!');
      setQuickTitle('');
      setQuickNextStep('');
      setQuickResponsible('');
      setQuickTemp('acompanhando');
    } catch (error: any) {
      toast.error('Erro ao adicionar: ' + error.message);
    } finally {
      setIsCreating(false);
    }
  };

  const patchStory = async (id: string, payload: Record<string, any>) => {
    if (!canEdit) return toast.error('Sem permissão para editar.');
    try {
      await updateDoc(doc(db, 'stories', id), {
        ...payload,
        updatedAt: Date.now(),
      });
    } catch (error: any) {
      toast.error('Erro ao atualizar: ' + error.message);
    }
  };

  const handleAssignPauteiro = async (story: RepercussionStory, newUid: string) => {
    await patchStory(story.id, {
      responsibleId: newUid,
      responsibleIds: newUid ? [newUid] : [],
    });
    if (newUid) {
      const name = displayNames[newUid] || users.find((u) => u.uid === newUid)?.name || 'pauteiro';
      toast.success(`Marcado para ${name}`);
    } else {
      toast.success('Assunto deixado sem responsável');
    }
  };

  const handleCycleTemperature = async (story: RepercussionStory) => {
    if (!canEdit) return;
    const current: StoryTemperature = story.temperature || 'acompanhando';
    const nextIdx = (TEMP_CYCLE.indexOf(current) + 1) % TEMP_CYCLE.length;
    const nextTemp = TEMP_CYCLE[nextIdx];
    await patchStory(story.id, { temperature: nextTemp });
  };

  const handleSaveQuickNote = async (story: RepercussionStory) => {
    const text = quickNoteText.trim();
    if (!text) return;
    const existingLogs = story.logs || [];
    const newLog: StoryLog = {
      id: crypto.randomUUID(),
      text,
      date: new Date().toISOString(),
      userId: userData?.uid || '',
    };
    await patchStory(story.id, {
      nextStep: text,
      logs: [...existingLogs, newLog],
    });
    toast.success('Nota atualizada!');
    setQuickNoteText('');
    setQuickNoteOpenId(null);
  };

  const handleDelete = async (id: string) => {
    if (!isAdmin) return toast.error('Apenas administradores podem excluir.');
    confirmAction('Deseja excluir este assunto definitivamente?', async () => {
      try {
        await deleteDoc(doc(db, 'stories', id));
        toast.success('Assunto excluído.');
      } catch (error: any) {
        toast.error('Erro: ' + error.message);
      }
    });
  };

  // Optional detail-drawer array helpers
  const addToArray = async (
    story: RepercussionStory,
    arrayField: 'pendencies' | 'phones' | 'links' | 'logs',
    obj: any
  ) => {
    if (!canEdit) return;
    const currentList = (story[arrayField] || []) as any[];
    await patchStory(story.id, {
      [arrayField]: [...currentList, { id: crypto.randomUUID(), ...obj }],
    });
  };

  const removeFromArray = async (
    story: RepercussionStory,
    arrayField: 'pendencies' | 'phones' | 'links' | 'logs',
    itemId: string
  ) => {
    if (!canEdit) return;
    confirmAction('Deseja remover este item?', async () => {
      const currentList = (story[arrayField] || []) as any[];
      await patchStory(story.id, {
        [arrayField]: currentList.filter((i) => i.id !== itemId),
      });
    });
  };

  const activeStories = useMemo(
    () => stories.filter((s) => s.status !== 'archived'),
    [stories]
  );
  const archivedStories = useMemo(
    () => stories.filter((s) => s.status === 'archived'),
    [stories]
  );

  const counts = useMemo(() => {
    const uid = userData?.uid || '';
    return {
      all: activeStories.length,
      mine: activeStories.filter((s) => getAllResponsibleIds(s).includes(uid)).length,
      unassigned: activeStories.filter((s) => getAllResponsibleIds(s).length === 0).length,
      hot: activeStories.filter((s) => (s.temperature || 'acompanhando') === 'quente').length,
    };
  }, [activeStories, userData?.uid]);

  const filteredActiveStories = useMemo(() => {
    const uid = userData?.uid || '';
    const q = searchTerm.trim().toLowerCase();

    return activeStories
      .filter((s) => {
        const respIds = getAllResponsibleIds(s);
        const temp = s.temperature || 'acompanhando';

        if (filterTab === 'mine' && !respIds.includes(uid)) return false;
        if (filterTab === 'unassigned' && respIds.length > 0) return false;
        if (filterTab === 'hot' && temp !== 'quente') return false;

        if (pauteiroFilter !== 'all') {
          if (pauteiroFilter === '__unassigned__') {
            if (respIds.length > 0) return false;
          } else if (!respIds.includes(pauteiroFilter)) {
            return false;
          }
        }

        if (q) {
          const respText = respIds.map((id) => displayNames[id] || '').join(' ').toLowerCase();
          const lastLogText = (s.logs && s.logs.length > 0 ? s.logs[s.logs.length - 1].text : '').toLowerCase();
          const haystack = `${s.title} ${s.nextStep || ''} ${s.description || ''} ${lastLogText} ${respText}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const ta = TEMP_CONFIG[a.temperature || 'acompanhando'].order;
        const tb = TEMP_CONFIG[b.temperature || 'acompanhando'].order;
        if (ta !== tb) return ta - tb;
        return getTimestampMs(b) - getTimestampMs(a);
      });
  }, [activeStories, filterTab, pauteiroFilter, searchTerm, userData?.uid, displayNames]);

  if (loading) {
    return <div className="p-8 text-center text-ric-muted text-sm font-medium">Carregando Radar de Assuntos...</div>;
  }

  return (
    <div className="space-y-4 max-w-6xl mx-auto">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-[#003366] to-[#004A8F] text-white px-5 py-4 rounded-xl shadow-md">
        <div className="flex items-center gap-3">
          <div className="bg-white/15 p-2 rounded-lg">
            <Compass size={22} />
          </div>
          <div>
            <h1 className="text-xl font-black tracking-tight uppercase">Radar de Assuntos</h1>
            <p className="text-blue-100 text-xs opacity-90">
              Lista rápida do que vale seguir e quem está tocando cada assunto
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs font-bold">
          <span className="bg-white/15 px-3 py-1.5 rounded-lg">
            {counts.all} {counts.all === 1 ? 'ativo' : 'ativos'}
          </span>
          {counts.unassigned > 0 && (
            <button
              type="button"
              onClick={() => {
                setFilterTab('unassigned');
                setPauteiroFilter('all');
              }}
              className="bg-amber-400 text-amber-950 px-3 py-1.5 rounded-lg hover:bg-amber-300 transition-colors cursor-pointer flex items-center gap-1"
            >
              <UserX size={13} />
              {counts.unassigned} sem dono
            </button>
          )}
        </div>
      </div>

      {/* 1-Line Quick Add Bar */}
      {canEdit && (
        <form
          onSubmit={handleQuickCreate}
          className="bg-white border border-ric-border rounded-xl p-3.5 shadow-sm space-y-2.5"
        >
          <div className="flex flex-col md:flex-row gap-2">
            <input
              type="text"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder="Novo assunto que vale seguir... (ex: Golpe do falso advogado em Curitiba)"
              className="flex-[2] text-sm font-semibold text-slate-800 border border-slate-300 rounded-lg px-3 py-2 focus:border-ric-blue focus:ring-1 focus:ring-ric-blue outline-none"
              required
            />
            <select
              value={quickResponsible}
              onChange={(e) => setQuickResponsible(e.target.value)}
              className="md:w-52 text-xs font-bold text-slate-700 bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-2 focus:border-ric-blue outline-none cursor-pointer"
              title="Pauteiro responsável"
            >
              <option value="">Sem responsável (livre)</option>
              {pauteiros.map((u) => (
                <option key={u.uid} value={u.uid}>
                  {displayNames[u.uid] || u.name || u.email}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={isCreating}
              className="bg-[#003366] hover:bg-[#004A8F] text-white px-4 py-2 rounded-lg font-black uppercase text-xs tracking-wider flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer disabled:opacity-60 shrink-0"
            >
              <Plus size={15} strokeWidth={3} />
              Adicionar
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
            <input
              type="text"
              value={quickNextStep}
              onChange={(e) => setQuickNextStep(e.target.value)}
              placeholder="Próximo passo / nota rápida (opcional — ex: Cobrar retorno da delegacia amanhã)"
              className="flex-1 text-xs text-slate-700 bg-slate-50/70 border border-slate-200 rounded-lg px-3 py-1.5 focus:bg-white focus:border-ric-blue outline-none"
            />
            <div className="flex items-center gap-1 shrink-0">
              {TEMP_CYCLE.map((t) => {
                const active = quickTemp === t;
                const cfg = TEMP_CONFIG[t];
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setQuickTemp(t)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer flex items-center gap-1 ${
                      active
                        ? cfg.badgeClass + ' ring-1 ring-offset-1 ring-slate-300'
                        : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${cfg.dotClass}`} />
                    {cfg.label}
                  </button>
                );
              })}
            </div>
          </div>
        </form>
      )}

      {/* Filter & Search Bar */}
      <div className="bg-white border border-ric-border rounded-xl p-3 shadow-xs flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all' as FilterTab, label: 'Todos', count: counts.all },
            { id: 'mine' as FilterTab, label: 'Meus assuntos', count: counts.mine },
            { id: 'unassigned' as FilterTab, label: 'Sem responsável', count: counts.unassigned },
            { id: 'hot' as FilterTab, label: 'Quentes', count: counts.hot },
          ].map((tab) => {
            const active = filterTab === tab.id;
            const highlightUnassigned = tab.id === 'unassigned' && tab.count > 0 && !active;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                  active
                    ? 'bg-[#003366] text-white shadow-2xs'
                    : highlightUnassigned
                    ? 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
                }`}
              >
                {tab.id === 'hot' && <Flame size={12} className={active ? 'text-amber-300' : 'text-red-500'} />}
                <span>{tab.label}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                    active ? 'bg-white/20 text-white' : 'bg-white text-slate-600'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <select
            value={pauteiroFilter}
            onChange={(e) => setPauteiroFilter(e.target.value)}
            className="text-xs font-bold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 outline-none focus:border-ric-blue cursor-pointer"
          >
            <option value="all">Todos os pauteiros</option>
            <option value="__unassigned__">Apenas sem responsável</option>
            {pauteiros.map((u) => (
              <option key={u.uid} value={u.uid}>
                {displayNames[u.uid] || u.name || u.email}
              </option>
            ))}
          </select>

          <div className="relative flex-1 sm:w-56">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar assunto ou pauteiro..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-ric-blue outline-none"
            />
          </div>
        </div>
      </div>

      {/* Compact Active Topics List */}
      {filteredActiveStories.length === 0 ? (
        <div className="bg-white p-10 text-center text-slate-500 border border-dashed border-slate-300 rounded-xl space-y-1">
          <p className="font-bold text-sm text-slate-700">Nenhum assunto encontrado neste filtro.</p>
          <p className="text-xs text-slate-400">
            Adicione um assunto na barra acima ou altere o filtro para ver tudo.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-ric-border rounded-xl shadow-xs divide-y divide-slate-100 overflow-hidden">
          {filteredActiveStories.map((story) => {
            const relatedProcesses = allProcesses.filter(
              (p) =>
                p.storyId === story.id ||
                (p.storyTitle &&
                  p.storyTitle.toLowerCase().trim() === story.title.toLowerCase().trim())
            );
            return (
              <TopicRow
                key={story.id}
                story={story}
                canEdit={canEdit}
                isAdmin={isAdmin}
                userData={userData}
                pauteiros={pauteiros}
                displayNames={displayNames}
                expanded={expandedId === story.id}
                onToggleExpand={() => setExpandedId(expandedId === story.id ? null : story.id)}
                quickNoteOpen={quickNoteOpenId === story.id}
                onToggleQuickNote={() => {
                  if (quickNoteOpenId === story.id) {
                    setQuickNoteOpenId(null);
                    setQuickNoteText('');
                  } else {
                    setQuickNoteOpenId(story.id);
                    setQuickNoteText('');
                  }
                }}
                quickNoteText={quickNoteText}
                setQuickNoteText={setQuickNoteText}
                onSaveQuickNote={() => handleSaveQuickNote(story)}
                onAssignPauteiro={(uid) => handleAssignPauteiro(story, uid)}
                onCycleTemperature={() => handleCycleTemperature(story)}
                onUpdateTitle={(title) => patchStory(story.id, { title })}
                onUpdateDesc={(description) => patchStory(story.id, { description })}
                onToggleArchive={() =>
                  patchStory(story.id, { status: story.status === 'archived' ? 'active' : 'archived' })
                }
                onDelete={() => handleDelete(story.id)}
                newItems={newItems}
                setNewItems={setNewItems}
                onTogglePendency={(pid, completed) => {
                  const updated = (story.pendencies || []).map((p) =>
                    p.id === pid ? { ...p, completed } : p
                  );
                  patchStory(story.id, { pendencies: updated });
                }}
                onAddPendency={() => {
                  const text = newItems[`pendency-${story.id}`];
                  if (!text?.trim()) return;
                  addToArray(story, 'pendencies', { text: text.trim(), completed: false });
                  setNewItems((prev) => ({ ...prev, [`pendency-${story.id}`]: '' }));
                }}
                onRemovePendency={(pid) => removeFromArray(story, 'pendencies', pid)}
                onAddPhone={() => {
                  const name = newItems[`phone-name-${story.id}`];
                  const number = newItems[`phone-number-${story.id}`];
                  if (!name?.trim() || !number?.trim())
                    return toast.error('Nome e número são obrigatórios.');
                  addToArray(story, 'phones', { name: name.trim(), number: number.trim() });
                  setNewItems((prev) => ({
                    ...prev,
                    [`phone-name-${story.id}`]: '',
                    [`phone-number-${story.id}`]: '',
                  }));
                }}
                onRemovePhone={(pid) => removeFromArray(story, 'phones', pid)}
                onAddLink={() => {
                  const title = newItems[`link-title-${story.id}`];
                  const url = newItems[`link-url-${story.id}`];
                  if (!title?.trim() || !url?.trim())
                    return toast.error('Título e URL são obrigatórios.');
                  let formatted = url.trim();
                  if (!/^https?:\/\//i.test(formatted)) formatted = 'https://' + formatted;
                  addToArray(story, 'links', { title: title.trim(), url: formatted });
                  setNewItems((prev) => ({
                    ...prev,
                    [`link-title-${story.id}`]: '',
                    [`link-url-${story.id}`]: '',
                  }));
                }}
                onRemoveLink={(lid) => removeFromArray(story, 'links', lid)}
                onRemoveLog={(lid) => removeFromArray(story, 'logs', lid)}
                processes={relatedProcesses}
              />
            );
          })}
        </div>
      )}

      {/* Collapsible Archived Section */}
      {archivedStories.length > 0 && (
        <div className="pt-2">
          <button
            type="button"
            onClick={() => setShowArchived(!showArchived)}
            className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 hover:text-slate-700 px-1 py-1 cursor-pointer"
          >
            <Archive size={14} />
            <span>Encerrados / Arquivados ({archivedStories.length})</span>
            {showArchived ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>

          {showArchived && (
            <div className="mt-2 bg-white/80 border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden opacity-85">
              {archivedStories.map((story) => {
                const respId = getPrimaryResponsibleId(story);
                return (
                  <div
                    key={story.id}
                    className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="font-bold text-slate-600 line-through">{story.title}</span>
                      {respId && (
                        <span className="ml-2 text-[11px] text-slate-400">
                          · {displayNames[respId] || 'Pauteiro'}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => patchStory(story.id, { status: 'active' })}
                          className="px-2.5 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 rounded-lg font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw size={12} /> Reativar
                        </button>
                      )}
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => handleDelete(story.id)}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 cursor-pointer"
                          title="Excluir definitivamente"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface TopicRowProps {
  story: RepercussionStory;
  canEdit: boolean;
  isAdmin: boolean;
  userData: UserData | null;
  pauteiros: UserData[];
  displayNames: Record<string, string>;
  expanded: boolean;
  onToggleExpand: () => void;
  quickNoteOpen: boolean;
  onToggleQuickNote: () => void;
  quickNoteText: string;
  setQuickNoteText: (v: string) => void;
  onSaveQuickNote: () => void;
  onAssignPauteiro: (uid: string) => void;
  onCycleTemperature: () => void;
  onUpdateTitle: (title: string) => void;
  onUpdateDesc: (desc: string) => void;
  onToggleArchive: () => void;
  onDelete: () => void;
  newItems: Record<string, string>;
  setNewItems: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  onTogglePendency: (pid: string, completed: boolean) => void;
  onAddPendency: () => void;
  onRemovePendency: (pid: string) => void;
  onAddPhone: () => void;
  onRemovePhone: (pid: string) => void;
  onAddLink: () => void;
  onRemoveLink: (lid: string) => void;
  onRemoveLog: (lid: string) => void;
  processes: LegalProcess[];
}

const TopicRow: React.FC<TopicRowProps> = ({
  story,
  canEdit,
  isAdmin,
  userData,
  pauteiros,
  displayNames,
  expanded,
  onToggleExpand,
  quickNoteOpen,
  onToggleQuickNote,
  quickNoteText,
  setQuickNoteText,
  onSaveQuickNote,
  onAssignPauteiro,
  onCycleTemperature,
  onUpdateTitle,
  onUpdateDesc,
  onToggleArchive,
  onDelete,
  newItems,
  setNewItems,
  onTogglePendency,
  onAddPendency,
  onRemovePendency,
  onAddPhone,
  onRemovePhone,
  onAddLink,
  onRemoveLink,
  onRemoveLog,
  processes,
}) => {
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editTitleVal, setEditTitleVal] = useState(story.title);
  const [isEditingDesc, setIsEditingDesc] = useState(false);
  const [editDescVal, setEditDescVal] = useState(story.description || '');

  const temp: StoryTemperature = story.temperature || 'acompanhando';
  const tempCfg = TEMP_CONFIG[temp];
  const primaryRespId = getPrimaryResponsibleId(story);
  const freshness = formatFreshness(getTimestampMs(story));

  const latestNote =
    story.nextStep?.trim() ||
    (story.logs && story.logs.length > 0 ? story.logs[story.logs.length - 1].text : '') ||
    story.description?.trim() ||
    '';

  const extraCounts =
    (story.phones?.length || 0) +
    (story.links?.length || 0) +
    (story.pendencies?.filter((p) => !p.completed).length || 0) +
    processes.length;

  return (
    <div className={`transition-colors ${expanded ? 'bg-blue-50/20' : 'hover:bg-slate-50/70'}`}>
      {/* Main Compact Row */}
      <div className="px-4 py-3 flex flex-col md:flex-row md:items-center gap-3">
        {/* Left: Temperature + Title + Next step */}
        <div className="flex-1 min-w-0">
          <div className="flex items-start gap-2.5">
            <button
              type="button"
              onClick={onCycleTemperature}
              disabled={!canEdit}
              title={canEdit ? 'Clique para mudar temperatura (Quente / Seguindo / Aguardando)' : tempCfg.label}
              className={`mt-0.5 px-2 py-0.5 rounded-md text-[10px] font-black uppercase border flex items-center gap-1 shrink-0 transition-colors ${tempCfg.badgeClass} ${
                canEdit ? 'cursor-pointer' : 'cursor-default'
              }`}
            >
              {temp === 'quente' ? (
                <Flame size={11} className="text-red-600" />
              ) : temp === 'acompanhando' ? (
                <Eye size={11} className="text-blue-600" />
              ) : (
                <Clock size={11} className="text-amber-600" />
              )}
              <span>{tempCfg.short}</span>
            </button>

            <div className="min-w-0 flex-1">
              {isEditingTitle ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={editTitleVal}
                    onChange={(e) => setEditTitleVal(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && editTitleVal.trim()) {
                        onUpdateTitle(editTitleVal.trim());
                        setIsEditingTitle(false);
                      }
                      if (e.key === 'Escape') {
                        setEditTitleVal(story.title);
                        setIsEditingTitle(false);
                      }
                    }}
                    className="flex-1 text-sm font-bold text-slate-900 border border-ric-blue rounded px-2 py-0.5 outline-none"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (editTitleVal.trim()) {
                        onUpdateTitle(editTitleVal.trim());
                        setIsEditingTitle(false);
                      }
                    }}
                    className="p-1 bg-emerald-600 text-white rounded cursor-pointer"
                  >
                    <Check size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditTitleVal(story.title);
                      setIsEditingTitle(false);
                    }}
                    className="p-1 bg-slate-200 text-slate-600 rounded cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 group">
                  <h3 className="text-[14px] font-extrabold text-slate-900 leading-snug truncate">
                    {story.title}
                  </h3>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditTitleVal(story.title);
                        setIsEditingTitle(true);
                      }}
                      className="text-slate-300 hover:text-ric-blue opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer shrink-0"
                      title="Renomear assunto"
                    >
                      <Edit3 size={12} />
                    </button>
                  )}
                </div>
              )}

              {/* Next step / latest note */}
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                {latestNote ? (
                  <span className="truncate max-w-xl text-slate-600">{latestNote}</span>
                ) : (
                  <span className="italic text-slate-400">Sem nota ainda</span>
                )}
                <span className="text-slate-300">·</span>
                <span
                  className={`text-[11px] font-semibold shrink-0 ${
                    freshness.isStale ? 'text-amber-600 font-bold' : 'text-slate-400'
                  }`}
                  title={freshness.isStale ? 'Sem atualização há 5+ dias' : 'Última atualização'}
                >
                  {freshness.label}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Responsible Pauteiro Selector + Quick Actions */}
        <div className="flex flex-wrap items-center gap-2 md:justify-end shrink-0">
          {/* Pauteiro Selector or 1-Click "Assumir" */}
          <div className="flex items-center gap-1.5">
            {!primaryRespId && canEdit && userData?.uid && (
              <button
                type="button"
                onClick={() => onAssignPauteiro(userData.uid)}
                className="px-2.5 py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 rounded-lg text-[11px] font-black uppercase flex items-center gap-1 transition-colors cursor-pointer"
                title="Marcar este assunto para mim"
              >
                <UserCheck size={12} /> Assumir
              </button>
            )}

            <select
              value={primaryRespId}
              disabled={!canEdit}
              onChange={(e) => onAssignPauteiro(e.target.value)}
              className={`text-xs font-bold rounded-lg px-2.5 py-1.5 border outline-none transition-colors max-w-[170px] ${
                primaryRespId
                  ? 'bg-blue-50/70 text-[#003366] border-blue-200 hover:border-blue-300'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              } ${canEdit ? 'cursor-pointer' : 'cursor-default opacity-80'}`}
              title="Pauteiro responsável"
            >
              <option value="">Sem responsável</option>
              {pauteiros.map((u) => (
                <option key={u.uid} value={u.uid}>
                  {displayNames[u.uid] || u.name || u.email}
                </option>
              ))}
              {primaryRespId && !pauteiros.some((u) => u.uid === primaryRespId) && (
                <option value={primaryRespId}>
                  {displayNames[primaryRespId] || 'Responsável'}
                </option>
              )}
            </select>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-1">
            {canEdit && (
              <button
                type="button"
                onClick={onToggleQuickNote}
                className={`px-2 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer flex items-center gap-1 ${
                  quickNoteOpen
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
                title="Atualizar próximo passo / adicionar nota"
              >
                <MessageSquarePlus size={13} />
                <span className="hidden sm:inline">Nota</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleExpand}
              className={`px-2 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer flex items-center gap-1 ${
                expanded
                  ? 'bg-[#003366] text-white border-[#003366]'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
              title="Ver detalhes, contatos, links e histórico"
            >
              <span>Detalhes</span>
              {extraCounts > 0 && (
                <span
                  className={`text-[10px] px-1 rounded font-mono ${
                    expanded ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {extraCounts}
                </span>
              )}
              {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            </button>

            {canEdit && (
              <button
                type="button"
                onClick={onToggleArchive}
                className="p-1.5 text-slate-400 hover:text-amber-700 hover:bg-amber-50 rounded-lg transition-colors cursor-pointer"
                title="Encerrar / Arquivar assunto"
              >
                <Archive size={15} />
              </button>
            )}

            {isAdmin && (
              <button
                type="button"
                onClick={onDelete}
                className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                title="Excluir"
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Inline 1-Line Quick Note Bar */}
      {quickNoteOpen && canEdit && (
        <div className="px-4 pb-3 pt-0.5">
          <div className="flex items-center gap-2 bg-emerald-50/70 border border-emerald-200 rounded-lg p-2">
            <input
              type="text"
              autoFocus
              value={quickNoteText}
              onChange={(e) => setQuickNoteText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onSaveQuickNote();
                if (e.key === 'Escape') onToggleQuickNote();
              }}
              placeholder="Anotar novidade ou próximo passo... (Enter para salvar)"
              className="flex-1 text-xs bg-white border border-emerald-200 rounded-md px-2.5 py-1.5 outline-none focus:border-emerald-500"
            />
            <button
              type="button"
              onClick={onSaveQuickNote}
              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-xs font-bold cursor-pointer shrink-0"
            >
              Salvar
            </button>
            <button
              type="button"
              onClick={onToggleQuickNote}
              className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Optional Expandable Details Drawer (Context, Processes, Contacts, Links, Pendencies, Logs) */}
      {expanded && (
        <div className="px-4 pb-4 pt-2 border-t border-slate-100 bg-slate-50/80 space-y-4">
          {/* Contexto */}
          <div className="bg-white p-3.5 rounded-xl border border-slate-200">
            <div className="flex items-center justify-between mb-1.5">
              <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <FileText size={13} /> Contexto / Resumo
              </h4>
              {canEdit && !isEditingDesc && (
                <button
                  type="button"
                  onClick={() => {
                    setEditDescVal(story.description || '');
                    setIsEditingDesc(true);
                  }}
                  className="text-xs font-bold text-ric-blue hover:underline cursor-pointer"
                >
                  Editar
                </button>
              )}
            </div>
            {isEditingDesc ? (
              <div className="space-y-2">
                <textarea
                  className="w-full text-xs border border-slate-300 rounded-lg p-2 min-h-[70px] outline-none focus:border-ric-blue"
                  value={editDescVal}
                  onChange={(e) => setEditDescVal(e.target.value)}
                  autoFocus
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateDesc(editDescVal.trim());
                      setIsEditingDesc(false);
                    }}
                    className="bg-emerald-600 text-white px-3 py-1 rounded-md text-[11px] font-bold uppercase cursor-pointer"
                  >
                    Salvar
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditingDesc(false)}
                    className="bg-slate-200 text-slate-700 px-3 py-1 rounded-md text-[11px] font-bold uppercase cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-700 whitespace-pre-line">
                {story.description || <span className="italic text-slate-400">Sem contexto detalhado.</span>}
              </p>
            )}
          </div>

          {/* Linked Legal Processes (if any, or quick link) */}
          {processes.length > 0 && (
            <div className="bg-white p-3.5 rounded-xl border border-amber-200">
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-[11px] font-black uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                  <Scale size={13} className="text-amber-600" /> Processos Vinculados ({processes.length})
                </h4>
                <Link
                  to="/processos"
                  className="text-[11px] font-bold text-amber-700 hover:underline flex items-center gap-1"
                >
                  Ver processos <ExternalLink size={11} />
                </Link>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {processes.map((proc) => (
                  <div
                    key={proc.id}
                    className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-slate-900 truncate">
                          {proc.processNumber}
                        </span>
                        {proc.isSecret && <Lock size={10} className="text-purple-600 shrink-0" />}
                      </div>
                      <span className="text-[10px] text-slate-500 block truncate">
                        {proc.court} {proc.defendants ? `· ${proc.defendants}` : ''}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(proc.processNumber);
                        toast.success(`Processo ${proc.processNumber} copiado!`);
                      }}
                      className="p-1.5 text-slate-400 hover:text-ric-blue rounded hover:bg-white cursor-pointer shrink-0"
                      title="Copiar número"
                    >
                      <Copy size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Pendências */}
            <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-2">
              <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <AlertCircle size={13} className="text-amber-500" /> Pendências
              </h4>
              <div className="space-y-1.5">
                {(story.pendencies || []).map((p) => (
                  <div key={p.id} className="flex items-start gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={p.completed}
                      disabled={!canEdit}
                      onChange={(e) => onTogglePendency(p.id, e.target.checked)}
                      className="mt-0.5"
                    />
                    <span className={`flex-1 ${p.completed ? 'line-through text-slate-400' : 'text-slate-800'}`}>
                      {p.text}
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => onRemovePendency(p.id)}
                        className="text-slate-300 hover:text-red-500 cursor-pointer"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {canEdit && (
                <div className="flex gap-1.5 pt-1">
                  <input
                    type="text"
                    value={newItems[`pendency-${story.id}`] || ''}
                    onChange={(e) => setNewItems((p) => ({ ...p, [`pendency-${story.id}`]: e.target.value }))}
                    onKeyDown={(e) => e.key === 'Enter' && onAddPendency()}
                    placeholder="Nova pendência..."
                    className="flex-1 text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 outline-none focus:border-ric-blue"
                  />
                  <button
                    type="button"
                    onClick={onAddPendency}
                    className="px-2.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg cursor-pointer"
                  >
                    <Plus size={14} />
                  </button>
                </div>
              )}
            </div>

            {/* Telefones de Fontes */}
            <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-2">
              <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <Phone size={13} className="text-emerald-600" /> Contatos / Fontes
              </h4>
              <div className="space-y-1.5">
                {(story.phones || []).map((p) => (
                  <div key={p.id} className="flex items-center justify-between text-xs bg-slate-50 px-2.5 py-1.5 rounded-lg">
                    <div>
                      <span className="font-bold text-slate-800">{p.name}</span>
                      <span className="ml-2 font-mono text-[11px] text-slate-500">{p.number}</span>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => onRemovePhone(p.id)}
                        className="text-slate-300 hover:text-red-500 cursor-pointer"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {canEdit && (
                <div className="flex gap-1.5 pt-1">
                  <input
                    type="text"
                    value={newItems[`phone-name-${story.id}`] || ''}
                    onChange={(e) => setNewItems((p) => ({ ...p, [`phone-name-${story.id}`]: e.target.value }))}
                    placeholder="Nome"
                    className="w-1/2 text-xs border border-slate-200 rounded-lg px-2 py-1.5 outline-none focus:border-ric-blue"
                  />
                  <input
                    type="text"
                    value={newItems[`phone-number-${story.id}`] || ''}
                    onChange={(e) => setNewItems((p) => ({ ...p, [`phone-number-${story.id}`]: e.target.value }))}
                    onKeyDown={(e) => e.key === 'Enter' && onAddPhone()}
                    placeholder="Telefone"
                    className="flex-1 text-xs border border-slate-200 rounded-lg px-2 py-1.5 outline-none focus:border-ric-blue"
                  />
                  <button
                    type="button"
                    onClick={onAddPhone}
                    className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg cursor-pointer"
                  >
                    <Plus size={14} />
                  </button>
                </div>
              )}
            </div>

            {/* Links */}
            <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-2">
              <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <LinkIcon size={13} className="text-indigo-500" /> Links / Referências
              </h4>
              <div className="space-y-1.5">
                {(story.links || []).map((l) => (
                  <div key={l.id} className="flex items-center justify-between gap-2 text-xs bg-slate-50 px-2.5 py-1.5 rounded-lg">
                    <a
                      href={l.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-ric-blue font-semibold hover:underline truncate"
                    >
                      {l.title}
                    </a>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => onRemoveLink(l.id)}
                        className="text-slate-300 hover:text-red-500 cursor-pointer shrink-0"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {canEdit && (
                <div className="flex gap-1.5 pt-1">
                  <input
                    type="text"
                    value={newItems[`link-title-${story.id}`] || ''}
                    onChange={(e) => setNewItems((p) => ({ ...p, [`link-title-${story.id}`]: e.target.value }))}
                    placeholder="Título"
                    className="w-2/5 text-xs border border-slate-200 rounded-lg px-2 py-1.5 outline-none focus:border-ric-blue"
                  />
                  <input
                    type="url"
                    value={newItems[`link-url-${story.id}`] || ''}
                    onChange={(e) => setNewItems((p) => ({ ...p, [`link-url-${story.id}`]: e.target.value }))}
                    onKeyDown={(e) => e.key === 'Enter' && onAddLink()}
                    placeholder="https://..."
                    className="flex-1 text-xs border border-slate-200 rounded-lg px-2 py-1.5 outline-none focus:border-ric-blue"
                  />
                  <button
                    type="button"
                    onClick={onAddLink}
                    className="px-2.5 py-1.5 bg-indigo-500 hover:bg-indigo-600 text-white rounded-lg cursor-pointer"
                  >
                    <Plus size={14} />
                  </button>
                </div>
              )}
            </div>

            {/* Histórico de notas */}
            <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-2">
              <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <History size={13} className="text-slate-500" /> Histórico de Notas ({story.logs?.length || 0})
              </h4>
              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                {(story.logs || [])
                  .slice()
                  .reverse()
                  .map((l) => (
                    <div
                      key={l.id}
                      className="text-xs bg-slate-50 border border-slate-100 rounded-lg p-2 relative group"
                    >
                      <div className="text-[10px] font-bold text-slate-400 flex justify-between mb-0.5">
                        <span>{new Date(l.date).toLocaleDateString('pt-BR')}</span>
                        <span>{displayNames[l.userId] || 'Redação'}</span>
                      </div>
                      <p className="text-slate-700 whitespace-pre-wrap">{l.text}</p>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => onRemoveLog(l.id)}
                          className="absolute top-1.5 right-1.5 text-slate-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                        >
                          <X size={12} />
                        </button>
                      )}
                    </div>
                  ))}
                {(!story.logs || story.logs.length === 0) && (
                  <p className="text-[11px] text-slate-400 italic">Nenhuma nota registrada.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
