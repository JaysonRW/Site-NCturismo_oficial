import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  Award,
  Building2,
  Bus,
  ChevronDown,
  ChevronsDown,
  Mouse,
  MapPin,
  Calendar,
  ArrowLeftRight,
  Search,
  Clock,
  SlidersHorizontal,
  ShieldCheck,
  Sparkles,
  Headphones,
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  X,
  Info,
  RefreshCw,
  ArrowRight,
  Layers,
  GitBranch,
  Armchair,
  MessageSquare,
  CreditCard,
  Shield,
  Receipt,
  Ticket,
  Lock,
} from 'lucide-react';
import {
  StopItem,
  SearchOption,
  SearchResponse,
  SeatMapResponse,
  SeatMatrixCell,
  ConnectionSuggestion,
  BookingPassengerInput,
  FALLBACK_STOPS,
  fetchRodoviarioConfig,
  searchRodoviarioStops,
  executeRodoviarioSearch,
  fetchRodoviarioSeats,
  fetchConnectionSuggestions,
  createRodoviarioBooking,
  deleteRodoviarioBooking,
  executeRodoviarioCheckout,
  fetchRodoviarioPurchaseGet,
} from '../lib/rodoviario';

interface RodoviarioViewProps {
  onBackToHome: () => void;
  onOpenDiagnosis?: () => void;
  onOpenBeneficios?: () => void;
}

type SortByOption = 'departure_asc' | 'price_asc' | 'duration_asc' | 'seats_desc';
type TimePeriodFilter = 'all' | 'madrugada' | 'manha' | 'tarde' | 'noite';
type TravelModeFilter = 'all' | 'direct' | 'connection';

interface SelectedSeatAssignment {
  segmentIndex: number;
  floorIndex: number;
  seatNumber: string;
  seatPrice: number;
  taxPrice: number;
  totalPrice: number;
  passengerNumber: number;
}

interface StagedLegSelection {
  option: SearchOption;
  seats: SelectedSeatAssignment[];
}

interface PassengerFormState {
  name: string;
  travelDocument: string;
  travelDocumentType: string;
  cpf: string;
  birthDate: string;
  cep: string;
  includeInsurance: boolean;
}

const createEmptyPassenger = (): PassengerFormState => ({
  name: '',
  travelDocument: '',
  travelDocumentType: 'RG',
  cpf: '',
  birthDate: '',
  cep: '',
  includeInsurance: false,
});

const INITIAL_PASSENGERS: PassengerFormState[] = [createEmptyPassenger()];

const formatBRL = (value: number) =>
  new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value);

const getDefaultFutureDate = (daysAhead = 3) => {
  const target = new Date();
  target.setDate(target.getDate() + daysAhead);
  return target.toISOString().split('T')[0];
};

const getTodayDate = () => {
  return new Date().toISOString().split('T')[0];
};

const formatDateShort = (yyyyMmDd: string) => {
  if (!yyyyMmDd) return '';
  const parts = yyyyMmDd.split('-');
  if (parts.length !== 3) return yyyyMmDd;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

const onlyDigits = (val: string) => val.replace(/\D/g, '');

const formatCpfMask = (val: string) => {
  const digits = onlyDigits(val).slice(0, 11);
  return digits
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
};

const formatCepMask = (val: string) => {
  const digits = onlyDigits(val).slice(0, 8);
  return digits.replace(/^(\d{5})(\d)/, '$1-$2');
};

const formatPhoneMask = (val: string) => {
  const digits = onlyDigits(val).slice(0, 11);
  if (digits.length <= 2) return digits ? `(${digits}` : '';
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
};

const formatCardNumberMask = (val: string) => {
  const digits = onlyDigits(val).slice(0, 16);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
};

const formatCardExpiryMask = (val: string) => {
  const digits = onlyDigits(val).slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
};

/**
 * Converte MM/AA digitado pelo usuário para AAAA-MM esperado pelo gateway.
 * Aceita também AAAA-MM caso colado diretamente.
 */
const toApiCardExpiry = (raw: string): string | null => {
  const trimmed = raw.trim();
  const isoMatch = /^(\d{4})[-/](\d{2})$/.exec(trimmed);
  if (isoMatch) {
    const monthNum = Number(isoMatch[2]);
    return monthNum >= 1 && monthNum <= 12 ? `${isoMatch[1]}-${isoMatch[2]}` : null;
  }

  const brMatch = /^(\d{2})\/(\d{2})$/.exec(trimmed);
  if (brMatch) {
    const monthNum = Number(brMatch[1]);
    if (monthNum < 1 || monthNum > 12) return null;
    return `20${brMatch[2]}-${brMatch[1]}`;
  }

  return null;
};

const isFinalPurchaseStatus = (status?: string) =>
  ['paid', 'confirmed', 'canceled', 'cancelled', 'refunded'].includes(
    String(status || '').toLowerCase()
  );

/**
 * Separa o nome específico da parada (ex.: "Passo Liso") do nome completo ("Laranjeiras do Sul, PR - Passo Liso")
 * para facilitar a leitura rápida por pessoas com vista cansada ou em telas estreitas.
 */
const formatSubstopDisplay = (
  parentStopName: string,
  subName: string
): { primary: string; context?: string } => {
  const dashIndex = subName.indexOf(' - ');
  if (dashIndex <= 0) {
    return { primary: subName };
  }

  const cityPrefix = subName.slice(0, dashIndex).trim();
  const pointName = subName.slice(dashIndex + 3).trim();
  const normalizedParent = parentStopName.toLowerCase();

  if (pointName && normalizedParent.startsWith(cityPrefix.toLowerCase())) {
    return {
      primary: pointName,
      context: subName,
    };
  }

  return { primary: subName };
};

interface StopSuggestionsDropdownProps {
  suggestions: StopItem[];
  onSelect: (stop: StopItem) => void;
  ariaLabel: string;
}

const StopSuggestionsDropdown: React.FC<StopSuggestionsDropdownProps> = ({
  suggestions,
  onSelect,
  ariaLabel,
}) => (
  <div
    role="listbox"
    aria-label={ariaLabel}
    className="absolute left-0 right-0 sm:right-auto sm:w-[440px] max-w-[92vw] top-full mt-1.5 max-h-80 overflow-y-auto rounded-2xl bg-white border border-slate-200 shadow-2xl shadow-slate-300/70 z-50 divide-y divide-slate-100"
  >
    {suggestions.map((stop) => {
      const isCityGroup = stop.id.startsWith('CIT_');
      return (
        <div key={stop.id}>
          <button
            type="button"
            onClick={() => onSelect(stop)}
            className="w-full px-4 py-3 text-left hover:bg-red-50/50 active:bg-red-50 flex items-start justify-between gap-2.5 transition-colors cursor-pointer"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <MapPin
                size={16}
                className={`mt-0.5 shrink-0 ${
                  isCityGroup ? 'text-[#C8102E]' : 'text-[#DB8902]'
                }`}
              />
              <span className="text-sm text-slate-900 font-bold leading-snug whitespace-normal break-words">
                {stop.name}
              </span>
            </div>
            {stop.stateCode && (
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded shrink-0 mt-0.5">
                {stop.stateCode}
              </span>
            )}
          </button>

          {stop.substops && stop.substops.length > 0 && (
            <div className="bg-slate-50/90 pl-4 pr-2 py-1 divide-y divide-slate-200/70 border-t border-slate-100">
              {stop.substops.map((sub) => {
                const { primary, context } = formatSubstopDisplay(stop.name, sub.name);
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() =>
                      onSelect({
                        id: sub.id,
                        name: sub.name,
                        url: sub.url,
                        stateCode: sub.stateCode,
                        isStation: true,
                      })
                    }
                    className="w-full pl-3 pr-2.5 py-2.5 text-left hover:bg-amber-50/80 active:bg-amber-50 border-l-2 border-[#DB8902]/45 flex items-start justify-between gap-2 transition-colors cursor-pointer rounded-r-lg"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-sm text-slate-800 font-semibold leading-snug whitespace-normal break-words">
                        {primary}
                      </div>
                      {context && (
                        <div className="text-xs text-slate-500 leading-snug whitespace-normal break-words">
                          {context}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      );
    })}
  </div>
);

interface InstitutionalLogoConfig {
  id: string;
  src: string;
  alt: string;
}

const INSTITUTIONAL_LOGOS: InstitutionalLogoConfig[] = [
  {
    id: 'cadastur',
    src: '/logo_cadastur.png',
    alt: 'Cadastur — Ministério do Turismo',
  },
  {
    id: 'iata',
    src: '/logo_iata.webp',
    alt: 'IATA — Credencial institucional do setor aéreo',
  },
  {
    id: 'abav',
    src: '/logo_ABAV.jpg',
    alt: 'ABAV — Associação Brasileira de Agências de Viagens',
  },
];

/** Selo oficial com imagem institucional padronizada em altura e container neutro */
const InstitutionalLogoBadge: React.FC<{
  src: string;
  alt: string;
  compact?: boolean;
}> = ({ src, alt, compact = false }) => (
  <span
    className={`inline-flex items-center justify-center rounded-xl bg-white border border-slate-200/90 shadow-2xs select-none overflow-hidden ${
      compact ? 'h-8 px-2 py-1' : 'h-10 px-3 py-1.5'
    }`}
  >
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={`${compact ? 'h-6 max-w-[84px]' : 'h-7 max-w-[110px]'} w-auto object-contain`}
    />
  </span>
);

export const RodoviarioView: React.FC<RodoviarioViewProps> = ({
  onBackToHome,
  onOpenDiagnosis,
  onOpenBeneficios,
}) => {
  // =========================================================================
  // SYSTEM CONFIG & MODE STATE
  // =========================================================================
  const [activeMode, setActiveMode] = useState<'demo' | 'sandbox'>('sandbox');

  // =========================================================================
  // SEARCH ENGINE STATE
  // =========================================================================
  const [originStop, setOriginStop] = useState<StopItem | null>(FALLBACK_STOPS[0]); // Rio de Janeiro, RJ - Novo Rio
  const [destinationStop, setDestinationStop] = useState<StopItem | null>(FALLBACK_STOPS[1]); // São Paulo - TODOS
  const [originQuery, setOriginQuery] = useState(FALLBACK_STOPS[0].name);
  const [destinationQuery, setDestinationQuery] = useState(FALLBACK_STOPS[1].name);

  const [originSuggestions, setOriginSuggestions] = useState<StopItem[]>([]);
  const [destinationSuggestions, setDestinationSuggestions] = useState<StopItem[]>([]);
  const [showOriginDropdown, setShowOriginDropdown] = useState(false);
  const [showDestinationDropdown, setShowDestinationDropdown] = useState(false);

  const [departureDate, setDepartureDate] = useState<string>(getDefaultFutureDate(3));
  const [returnDate, setReturnDate] = useState<string>('');
  const passengersCount = 1;
  const [includeConnections, setIncludeConnections] = useState<boolean>(true);

  const [validationError, setValidationError] = useState<string | null>(null);

  // =========================================================================
  // ROUND-TRIP & RESULTS STATE
  // =========================================================================
  const [activeTripStep, setActiveTripStep] = useState<'outbound' | 'inbound'>('outbound');
  const [stagedOutboundLeg, setStagedOutboundLeg] = useState<StagedLegSelection | null>(null);

  // Outbound Direct & Connection independent states
  const [outboundDirectLoading, setOutboundDirectLoading] = useState(false);
  const [outboundConnLoading, setOutboundConnLoading] = useState(false);
  const [outboundDirectRes, setOutboundDirectRes] = useState<SearchResponse | null>(null);
  const [outboundConnRes, setOutboundConnRes] = useState<SearchResponse | null>(null);
  const [outboundError, setOutboundError] = useState<string | null>(null);

  // Inbound Direct & Connection independent states
  const [inboundDirectLoading, setInboundDirectLoading] = useState(false);
  const [inboundConnLoading, setInboundConnLoading] = useState(false);
  const [inboundDirectRes, setInboundDirectRes] = useState<SearchResponse | null>(null);
  const [inboundConnRes, setInboundConnRes] = useState<SearchResponse | null>(null);
  const [inboundError, setInboundError] = useState<string | null>(null);

  // Fallback Connection Suggestions when 0 results
  const [connectionSuggestions, setConnectionSuggestions] = useState<ConnectionSuggestion[]>([]);

  // =========================================================================
  // LOCAL FILTERS & SORT STATE
  // =========================================================================
  const [sortBy, setSortBy] = useState<SortByOption>('departure_asc');
  const [selectedCompanies, setSelectedCompanies] = useState<string[]>([]);
  const [selectedClasses, setSelectedClasses] = useState<string[]>([]);
  const [timePeriod, setTimePeriod] = useState<TimePeriodFilter>('all');
  const [travelModeFilter, setTravelModeFilter] = useState<TravelModeFilter>('all');
  const [maxPriceFilter, setMaxPriceFilter] = useState<number>(1000);
  const [showMobileFilters, setShowMobileFilters] = useState<boolean>(false);
  const INITIAL_VISIBLE_RESULTS = 5;
  const RESULTS_PAGE_STEP = 10;
  const [visibleResultsCount, setVisibleResultsCount] = useState<number>(INITIAL_VISIBLE_RESULTS);

  // =========================================================================
  // SEAT MAP & CHECKOUT MODAL STATE
  // =========================================================================
  const [selectedOptionForSeats, setSelectedOptionForSeats] = useState<SearchOption | null>(null);
  const [seatMapData, setSeatMapData] = useState<SeatMapResponse | null>(null);
  const [seatMapLoading, setSeatMapLoading] = useState(false);
  const [seatMapError, setSeatMapError] = useState<string | null>(null);
  const [activeSegmentTab, setActiveSegmentTab] = useState<number>(1);
  const [activeFloorTab, setActiveFloorTab] = useState<number>(0);
  const [selectedSeats, setSelectedSeats] = useState<SelectedSeatAssignment[]>([]);

  // Booking & Checkout state (Inside Modal)
  const [passengersForm, setPassengersForm] = useState<PassengerFormState[]>(INITIAL_PASSENGERS);
  const [buyerEmail, setBuyerEmail] = useState<string>('');
  const [buyerName, setBuyerName] = useState<string>('');
  const [buyerCpf, setBuyerCpf] = useState<string>('');
  const [buyerPhone, setBuyerPhone] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'creditCard' | 'pix'>('creditCard');
  const [cardNumber, setCardNumber] = useState<string>('');
  const [cardHolder, setCardHolder] = useState<string>('');
  const [cardExpiresAt, setCardExpiresAt] = useState<string>('');
  const [cardCvv, setCardCvv] = useState<string>('');

  const [bookingLoading, setBookingLoading] = useState<boolean>(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [createdBooking, setCreatedBooking] = useState<any | null>(null);
  const BOOKING_HOLD_SECONDS = 10 * 60;
  const [bookingSecondsLeft, setBookingSecondsLeft] = useState<number>(BOOKING_HOLD_SECONDS);
  const [pixCopied, setPixCopied] = useState<boolean>(false);

  const [checkoutLoading, setCheckoutLoading] = useState<boolean>(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [completedPurchase, setCompletedPurchase] = useState<any | null>(null);
  const [checkingPurchaseStatus, setCheckingPurchaseStatus] = useState<boolean>(false);

  // Cronômetro visual de ~10 min enquanto a pré-reserva aguarda pagamento
  useEffect(() => {
    if (!createdBooking?.id || completedPurchase) {
      setBookingSecondsLeft(BOOKING_HOLD_SECONDS);
      return;
    }

    setBookingSecondsLeft(BOOKING_HOLD_SECONDS);
    const interval = setInterval(() => {
      setBookingSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);

    return () => clearInterval(interval);
  }, [createdBooking?.id, completedPurchase, BOOKING_HOLD_SECONDS]);

  // Polling automático para confirmar pagamento PIX / pedidos em confirmação
  useEffect(() => {
    if (!completedPurchase?.id || isFinalPurchaseStatus(completedPurchase?.status)) {
      return;
    }

    let attempts = 0;
    const MAX_ATTEMPTS = 75; // ~10 min em intervalos de 8s

    const timer = setInterval(async () => {
      attempts += 1;
      if (attempts > MAX_ATTEMPTS) {
        clearInterval(timer);
        return;
      }

      try {
        const res = await fetchRodoviarioPurchaseGet({
          id: completedPurchase.id,
          email: buyerEmail.trim() || 'homologacao@ncturismo.com.br',
        });
        if (res.purchase) {
          setCompletedPurchase(res.purchase);
        }
      } catch {
        // Silencioso no polling automático; cliente também dispõe do botão manual
      }
    }, 8000);

    return () => clearInterval(timer);
  }, [completedPurchase?.id, completedPurchase?.status, buyerEmail]);

  // Refs for closing dropdowns on outside click and focusing inputs after clearing
  const originRef = useRef<HTMLDivElement>(null);
  const destinationRef = useRef<HTMLDivElement>(null);
  const originInputRef = useRef<HTMLInputElement>(null);
  const destinationInputRef = useRef<HTMLInputElement>(null);
  const loadMoreSectionRef = useRef<HTMLDivElement>(null);

  const handleScrollToMoreResults = () => {
    loadMoreSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  // =========================================================================
  // INITIALIZATION & CONFIG LOAD
  // =========================================================================
  useEffect(() => {
    fetchRodoviarioConfig().then((cfg) => {
      setActiveMode(cfg.mode);
    });
  }, []);

  // Run initial search automatically on page open
  useEffect(() => {
    handleRunSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Close autocomplete dropdowns on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (originRef.current && !originRef.current.contains(e.target as Node)) {
        setShowOriginDropdown(false);
      }
      if (destinationRef.current && !destinationRef.current.contains(e.target as Node)) {
        setShowDestinationDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Debounced Origin Stop Search
  useEffect(() => {
    const timer = setTimeout(() => {
      searchRodoviarioStops(originQuery, activeMode).then(setOriginSuggestions);
    }, 180);
    return () => clearTimeout(timer);
  }, [originQuery, activeMode]);

  // Debounced Destination Stop Search
  useEffect(() => {
    const timer = setTimeout(() => {
      searchRodoviarioStops(destinationQuery, activeMode).then(setDestinationSuggestions);
    }, 180);
    return () => clearTimeout(timer);
  }, [destinationQuery, activeMode]);

  // =========================================================================
  // HANDLERS: SEARCH & AUTOCOMPLETE
  // =========================================================================
  const handleSwapStops = () => {
    const tempStop = originStop;
    const tempQuery = originQuery;
    setOriginStop(destinationStop);
    setOriginQuery(destinationQuery);
    setDestinationStop(tempStop);
    setDestinationQuery(tempQuery);
    setValidationError(null);
  };

  // Limpa apenas a origem e devolve foco para seleção imediata na lista
  const handleClearOrigin = () => {
    setOriginQuery('');
    setOriginStop(null);
    setValidationError(null);
    setShowOriginDropdown(true);
    originInputRef.current?.focus();
  };

  // Limpa apenas o destino e devolve foco para seleção imediata na lista
  const handleClearDestination = () => {
    setDestinationQuery('');
    setDestinationStop(null);
    setValidationError(null);
    setShowDestinationDropdown(true);
    destinationInputRef.current?.focus();
  };

  // Limpa todos os campos principais da busca para recomeçar rápido
  const handleClearSearch = () => {
    setOriginQuery('');
    setOriginStop(null);
    setDestinationQuery('');
    setDestinationStop(null);
    setReturnDate('');
    setStagedOutboundLeg(null);
    setActiveTripStep('outbound');
    setValidationError(null);
    setShowDestinationDropdown(false);
    setShowOriginDropdown(true);
    originInputRef.current?.focus();
  };

  const handleSelectOrigin = (stop: StopItem) => {
    setOriginStop(stop);
    setOriginQuery(stop.name);
    setShowOriginDropdown(false);
    setValidationError(null);
  };

  const handleSelectDestination = (stop: StopItem) => {
    setDestinationStop(stop);
    setDestinationQuery(stop.name);
    setShowDestinationDropdown(false);
    setValidationError(null);
  };

  const handleRunSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setValidationError(null);
    setOutboundError(null);
    setInboundError(null);
    setConnectionSuggestions([]);
    setStagedOutboundLeg(null);

    if (!originStop || originStop.name.trim() !== originQuery.trim()) {
      setValidationError('Selecione uma cidade ou rodoviária válida na lista de Origem.');
      return;
    }
    if (!destinationStop || destinationStop.name.trim() !== destinationQuery.trim()) {
      setValidationError('Selecione uma cidade ou rodoviária válida na lista de Destino.');
      return;
    }
    if (originStop.id === destinationStop.id) {
      setValidationError('Origem e destino não podem ser iguais.');
      return;
    }

    const today = getTodayDate();
    if (!departureDate || departureDate < today) {
      setValidationError('A data de ida deve ser hoje ou uma data futura válida.');
      return;
    }

    if (returnDate && returnDate < departureDate) {
      setValidationError('A data de volta deve ser igual ou posterior à data de ida.');
      return;
    }

    setActiveTripStep('outbound');
    setOutboundDirectLoading(true);
    setOutboundDirectRes(null);
    setOutboundConnRes(null);

    if (includeConnections) {
      setOutboundConnLoading(true);
    }

    // Outbound Direct fetch
    executeRodoviarioSearch({
      from: originStop.id,
      to: destinationStop.id,
      travelDate: departureDate,
      travelType: 'direct',
      mode: activeMode,
    })
      .then((res) => {
        setOutboundDirectRes(res);
        if (res.options.length === 0) {
          fetchConnectionSuggestions(originStop.id, destinationStop.id, activeMode).then(
            setConnectionSuggestions
          );
        }
      })
      .catch((err) => {
        setOutboundError(err.message || 'Erro ao buscar viagens diretas.');
      })
      .finally(() => {
        setOutboundDirectLoading(false);
      });

    // Outbound Connection fetch (parallel & independent)
    if (includeConnections) {
      executeRodoviarioSearch({
        from: originStop.id,
        to: destinationStop.id,
        travelDate: departureDate,
        travelType: 'connection',
        mode: activeMode,
      })
        .then((res) => {
          setOutboundConnRes(res);
        })
        .catch(() => { })
        .finally(() => {
          setOutboundConnLoading(false);
        });
    }

    // Inbound Search if returnDate is set
    if (returnDate) {
      setInboundDirectLoading(true);
      setInboundDirectRes(null);
      setInboundConnRes(null);
      if (includeConnections) setInboundConnLoading(true);

      executeRodoviarioSearch({
        from: destinationStop.id,
        to: originStop.id,
        travelDate: returnDate,
        travelType: 'direct',
        mode: activeMode,
      })
        .then((res) => {
          setInboundDirectRes(res);
        })
        .catch((err) => {
          setInboundError(err.message || 'Erro ao buscar viagens de volta.');
        })
        .finally(() => {
          setInboundDirectLoading(false);
        });

      if (includeConnections) {
        executeRodoviarioSearch({
          from: destinationStop.id,
          to: originStop.id,
          travelDate: returnDate,
          travelType: 'connection',
          mode: activeMode,
        })
          .then((res) => {
            setInboundConnRes(res);
          })
          .catch(() => { })
          .finally(() => {
            setInboundConnLoading(false);
          });
      }
    }
  };

  // =========================================================================
  // DERIVED RESULTS & LOCAL FILTERING
  // =========================================================================
  const activeDirectRes = activeTripStep === 'outbound' ? outboundDirectRes : inboundDirectRes;
  const activeConnRes = activeTripStep === 'outbound' ? outboundConnRes : inboundConnRes;
  const isDirectLoading = activeTripStep === 'outbound' ? outboundDirectLoading : inboundDirectLoading;
  const isConnLoading = activeTripStep === 'outbound' ? outboundConnLoading : inboundConnLoading;
  const activeError = activeTripStep === 'outbound' ? outboundError : inboundError;

  const combinedOptions = useMemo(() => {
    const directList = activeDirectRes?.options || [];
    const connList = includeConnections ? activeConnRes?.options || [] : [];
    return [...directList, ...connList];
  }, [activeDirectRes, activeConnRes, includeConnections]);

  const availableCompanies = useMemo(() => {
    const set = new Set<string>();
    combinedOptions.forEach((opt) => set.add(opt.company.name));
    return Array.from(set);
  }, [combinedOptions]);

  const availableClasses = useMemo(() => {
    const set = new Set<string>();
    combinedOptions.forEach((opt) => set.add(opt.seatClass));
    return Array.from(set);
  }, [combinedOptions]);

  const highestOptionPrice = useMemo(() => {
    if (combinedOptions.length === 0) return 1000;
    const max = Math.max(...combinedOptions.map((o) => o.pricing.totalPrice));
    return Math.ceil(max / 10) * 10 + 50;
  }, [combinedOptions]);

  useEffect(() => {
    setMaxPriceFilter(highestOptionPrice);
  }, [highestOptionPrice]);

  const filteredAndSortedOptions = useMemo(() => {
    return combinedOptions
      .filter((opt) => {
        if (travelModeFilter !== 'all' && opt.travelType !== travelModeFilter) return false;
        if (selectedCompanies.length > 0 && !selectedCompanies.includes(opt.company.name)) return false;
        if (selectedClasses.length > 0 && !selectedClasses.includes(opt.seatClass)) return false;
        if (opt.pricing.totalPrice > maxPriceFilter) return false;

        if (timePeriod !== 'all') {
          const hour = parseInt(opt.departure.time.split(':')[0] || '0', 10);
          if (timePeriod === 'madrugada' && !(hour >= 0 && hour < 6)) return false;
          if (timePeriod === 'manha' && !(hour >= 6 && hour < 12)) return false;
          if (timePeriod === 'tarde' && !(hour >= 12 && hour < 18)) return false;
          if (timePeriod === 'noite' && !(hour >= 18 && hour <= 23)) return false;
        }

        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'price_asc') return a.pricing.totalPrice - b.pricing.totalPrice;
        if (sortBy === 'duration_asc') return a.durationMinutes - b.durationMinutes;
        if (sortBy === 'seats_desc') return b.availableSeats - a.availableSeats;
        return a.departure.time.localeCompare(b.departure.time);
      });
  }, [
    combinedOptions,
    travelModeFilter,
    selectedCompanies,
    selectedClasses,
    maxPriceFilter,
    timePeriod,
    sortBy,
  ]);

  const resetFilters = () => {
    setSelectedCompanies([]);
    setSelectedClasses([]);
    setTimePeriod('all');
    setTravelModeFilter('all');
    setMaxPriceFilter(highestOptionPrice);
    setVisibleResultsCount(INITIAL_VISIBLE_RESULTS);
  };

  // Reseta a janela de visualização para 5 itens sempre que mudar busca, trecho, filtros ou ordenação
  useEffect(() => {
    setVisibleResultsCount(INITIAL_VISIBLE_RESULTS);
  }, [
    activeTripStep,
    outboundDirectRes,
    inboundDirectRes,
    travelModeFilter,
    selectedCompanies,
    selectedClasses,
    maxPriceFilter,
    timePeriod,
    sortBy,
  ]);

  const visibleOptions = useMemo(
    () => filteredAndSortedOptions.slice(0, visibleResultsCount),
    [filteredAndSortedOptions, visibleResultsCount]
  );
  const remainingResultsCount = Math.max(0, filteredAndSortedOptions.length - visibleOptions.length);
  const nextResultsBatchCount = Math.min(RESULTS_PAGE_STEP, remainingResultsCount);

  // =========================================================================
  // HANDLERS: SEAT MAP, BOOKING & CHECKOUT
  // =========================================================================
  const handleOpenSeatMap = async (option: SearchOption) => {
    setSelectedOptionForSeats(option);
    setSeatMapData(null);
    setSeatMapError(null);
    setSelectedSeats([]);
    setActiveSegmentTab(1);
    setActiveFloorTab(0);
    setBookingError(null);
    setCreatedBooking(null);
    setCheckoutError(null);
    setCompletedPurchase(null);
    setSeatMapLoading(true);

    try {
      const response = await fetchRodoviarioSeats(option, activeMode);
      setSeatMapData(response);
      if (response.segments.length > 0) {
        setActiveSegmentTab(response.segments[0].segmentIndex);
        if (response.segments[0].floors.length > 0) {
          setActiveFloorTab(response.segments[0].floors[0].floorIndex);
        }
      }
    } catch (err: any) {
      setSeatMapError(err.message || 'Não foi possível carregar o mapa de poltronas desta viagem.');
    } finally {
      setSeatMapLoading(false);
    }
  };

  const releaseActiveBooking = (clearSeatsOrError = false) => {
    if (createdBooking?.id && !completedPurchase) {
      void deleteRodoviarioBooking(String(createdBooking.id)).catch(() => {
        // Best-effort: caso já tenha expirado no gateway, apenas segue o fluxo local
      });
    }
    setCreatedBooking(null);
    if (clearSeatsOrError) {
      setCheckoutError(null);
    }
  };

  const handleCloseSeatMap = () => {
    releaseActiveBooking(true);
    setSelectedOptionForSeats(null);
    setSeatMapData(null);
    setSelectedSeats([]);
    setCompletedPurchase(null);
  };

  const handleStageOutboundAndGoToInbound = () => {
    if (!selectedOptionForSeats) return;
    setStagedOutboundLeg({
      option: selectedOptionForSeats,
      seats: [...selectedSeats],
    });
    handleCloseSeatMap();
    setActiveTripStep('inbound');
    window.scrollTo({ top: 320, behavior: 'smooth' });
  };

  const handleToggleSeat = (cell: SeatMatrixCell, segmentIndex: number, floorIndex: number) => {
    if (cell.type !== 'seat' || cell.occupied || !cell.seatNumber) return;

    const existingIdx = selectedSeats.findIndex(
      (s) => s.segmentIndex === segmentIndex && s.seatNumber === cell.seatNumber
    );

    if (existingIdx >= 0) {
      const updated = selectedSeats.filter((_, idx) => idx !== existingIdx);
      const reindexed = updated.map((item) => {
        const sameSeg = updated.filter((u) => u.segmentIndex === item.segmentIndex);
        return {
          ...item,
          passengerNumber: sameSeg.indexOf(item) + 1,
        };
      });
      setSelectedSeats(reindexed);
      setCreatedBooking(null);
      return;
    }

    const currentSegSeats = selectedSeats.filter((s) => s.segmentIndex === segmentIndex);
    if (currentSegSeats.length >= passengersCount) {
      const withoutOldest = selectedSeats.filter(
        (s) => !(s.segmentIndex === segmentIndex && s.passengerNumber === passengersCount)
      );
      const nextSeat: SelectedSeatAssignment = {
        segmentIndex,
        floorIndex,
        seatNumber: cell.seatNumber,
        seatPrice: cell.pricing?.seatPrice ?? selectedOptionForSeats?.pricing.seatPrice ?? 0,
        taxPrice: cell.pricing?.taxPrice ?? selectedOptionForSeats?.pricing.taxPrice ?? 0,
        totalPrice: cell.pricing?.totalPrice ?? selectedOptionForSeats?.pricing.totalPrice ?? 0,
        passengerNumber: passengersCount,
      };
      setSelectedSeats([...withoutOldest, nextSeat]);
      setCreatedBooking(null);
      return;
    }

    const nextSeat: SelectedSeatAssignment = {
      segmentIndex,
      floorIndex,
      seatNumber: cell.seatNumber,
      seatPrice: cell.pricing?.seatPrice ?? selectedOptionForSeats?.pricing.seatPrice ?? 0,
      taxPrice: cell.pricing?.taxPrice ?? selectedOptionForSeats?.pricing.taxPrice ?? 0,
      totalPrice: cell.pricing?.totalPrice ?? selectedOptionForSeats?.pricing.totalPrice ?? 0,
      passengerNumber: currentSegSeats.length + 1,
    };

    const updatedList = [...selectedSeats, nextSeat];
    setSelectedSeats(updatedList);
    setCreatedBooking(null);

    // Em viagens com conexão (2 trechos), assim que o usuário seleciona todas as poltronas do 1º trecho,
    // avança automaticamente para a aba do 2º trecho para escolher o assento da conexão
    if (
      seatMapData &&
      seatMapData.segments.length > 1 &&
      segmentIndex === 1 &&
      currentSegSeats.length + 1 >= passengersCount
    ) {
      const seg2Count = updatedList.filter((s) => s.segmentIndex === 2).length;
      if (seg2Count < passengersCount) {
        const seg2Obj = seatMapData.segments.find((s) => s.segmentIndex === 2);
        setActiveSegmentTab(2);
        if (seg2Obj && seg2Obj.floors.length > 0) {
          setActiveFloorTab(seg2Obj.floors[0].floorIndex);
        }
      }
    }
  };

  // =========================================================================
  // HANDLERS: BOOKING & CHECKOUT
  // =========================================================================
  const buildLegPassengersPayload = (
    option: SearchOption,
    seatsForLeg: SelectedSeatAssignment[]
  ): BookingPassengerInput[] => {
    const isConn = option.travelType === 'connection';
    const seg1Seats = seatsForLeg
      .filter((s) => s.segmentIndex === 1)
      .sort((a, b) => a.passengerNumber - b.passengerNumber);
    const seg2Seats = seatsForLeg
      .filter((s) => s.segmentIndex === 2)
      .sort((a, b) => a.passengerNumber - b.passengerNumber);

    return Array.from({ length: passengersCount }).map((_, idx) => {
      const pForm = passengersForm[idx] || createEmptyPassenger();
      const primarySeat = seg1Seats[idx]?.seatNumber || seatsForLeg[idx]?.seatNumber || '01';
      const connSeat = isConn ? seg2Seats[idx]?.seatNumber || primarySeat : undefined;

      return {
        name: pForm.name.trim(),
        travelDocument: pForm.travelDocument.trim(),
        travelDocumentType: pForm.travelDocumentType || 'RG',
        cpf: pForm.cpf.trim(),
        birthDate: pForm.birthDate.trim(),
        seatNumber: primarySeat,
        ...(isConn && connSeat ? { connectionSeatNumber: connSeat } : {}),
        includeInsurance: pForm.includeInsurance,
        ...(pForm.includeInsurance
          ? {
            insurance: {
              cpf: pForm.cpf.trim(),
              birthDate: pForm.birthDate.trim(),
              bithDate: pForm.birthDate.trim(),
              cep: pForm.cep.trim(),
            },
          }
          : {}),
      };
    });
  };

  const handleExecuteBooking = async () => {
    if (!selectedOptionForSeats) return;

    for (let i = 0; i < passengersCount; i++) {
      const p = passengersForm[i] || createEmptyPassenger();
      if (!p.name.trim() || !p.travelDocument.trim() || !p.cpf.trim() || !p.birthDate.trim()) {
        setBookingError(`Preencha todos os dados obrigatórios do Passageiro ${i + 1} (Nome, RG, CPF e Data de Nascimento).`);
        return;
      }
      if (onlyDigits(p.cpf).length !== 11) {
        setBookingError(`Informe os 11 dígitos do CPF do Passageiro ${i + 1}.`);
        return;
      }
      if (p.includeInsurance && onlyDigits(p.cep).length !== 8) {
        setBookingError(`Informe um CEP válido com 8 dígitos para o Passageiro ${i + 1} (Seguro Viagem).`);
        return;
      }
    }

    setBookingLoading(true);
    setBookingError(null);
    setCreatedBooking(null);
    setCompletedPurchase(null);

    try {
      const travelsPayload = [];

      // Se estamos na etapa de Volta e existe uma Ida salva, enviamos [Ida, Volta] no mesmo booking
      if (activeTripStep === 'inbound' && stagedOutboundLeg) {
        travelsPayload.push({
          optionId: stagedOutboundLeg.option.optionId,
          travelId: stagedOutboundLeg.option.externalTravelId,
          passengers: buildLegPassengersPayload(stagedOutboundLeg.option, stagedOutboundLeg.seats),
        });
      }

      travelsPayload.push({
        optionId: selectedOptionForSeats.optionId,
        travelId: selectedOptionForSeats.externalTravelId,
        passengers: buildLegPassengersPayload(selectedOptionForSeats, selectedSeats),
      });

      const res = await createRodoviarioBooking({
        travels: travelsPayload,
      });

      // Auto-preenche nome e CPF do comprador com Passageiro 1 se ainda vazios (mantendo edição livre)
      if (!buyerName.trim() && passengersForm[0]?.name.trim()) {
        setBuyerName(passengersForm[0].name.trim());
      }
      if (!buyerCpf.trim() && passengersForm[0]?.cpf.trim()) {
        setBuyerCpf(formatCpfMask(passengersForm[0].cpf));
      }

      setCreatedBooking(res.booking);
    } catch (err: any) {
      setBookingError(err.message || 'Não foi possível criar a pré-reserva. Verifique os dados e tente novamente.');
    } finally {
      setBookingLoading(false);
    }
  };

  const handleRefreshPurchaseStatus = async () => {
    if (!completedPurchase?.id || checkingPurchaseStatus) return;
    setCheckingPurchaseStatus(true);
    try {
      const res = await fetchRodoviarioPurchaseGet({
        id: completedPurchase.id,
        email: buyerEmail.trim() || 'homologacao@ncturismo.com.br',
      });
      if (res.purchase) {
        setCompletedPurchase(res.purchase);
      }
    } catch {
      // Mantém estado atual caso consulta falhe momentaneamente
    } finally {
      setCheckingPurchaseStatus(false);
    }
  };

  const handleExecuteCheckout = async () => {
    if (!createdBooking?.id) return;

    if (!buyerEmail.trim() || !buyerName.trim() || !buyerCpf.trim() || !buyerPhone.trim()) {
      setCheckoutError('Preencha e-mail, nome completo, CPF e telefone do comprador para concluir o pagamento.');
      return;
    }

    if (onlyDigits(buyerCpf).length !== 11) {
      setCheckoutError('Informe um CPF válido com 11 dígitos para o comprador.');
      return;
    }

    if (onlyDigits(buyerPhone).length < 10) {
      setCheckoutError('Informe um telefone/WhatsApp válido com DDD.');
      return;
    }

    const formattedExpiry = paymentMethod === 'creditCard' ? toApiCardExpiry(cardExpiresAt) : null;

    if (paymentMethod === 'creditCard') {
      if (!cardNumber.trim() || !cardHolder.trim() || !cardExpiresAt.trim() || !cardCvv.trim()) {
        setCheckoutError('Preencha todos os dados do cartão de crédito.');
        return;
      }
      if (onlyDigits(cardNumber).length < 13) {
        setCheckoutError('Número do cartão incompleto.');
        return;
      }
      if (!formattedExpiry) {
        setCheckoutError('Informe a validade do cartão no formato MM/AA (ex.: 10/30).');
        return;
      }
      if (onlyDigits(cardCvv).length < 3) {
        setCheckoutError('Informe um CVV válido (3 ou 4 dígitos).');
        return;
      }
    }

    setCheckoutLoading(true);
    setCheckoutError(null);
    setCompletedPurchase(null);

    try {
      const isRoundTripOrder = Boolean(returnDate && stagedOutboundLeg);
      const primaryLegOption =
        isRoundTripOrder && stagedOutboundLeg ? stagedOutboundLeg.option : selectedOptionForSeats;
      const insuranceCount = Array.from({ length: passengersCount }).filter(
        (_, idx) => (passengersForm[idx] || createEmptyPassenger()).includeInsurance
      ).length;

      const allLegSeats = [
        ...(isRoundTripOrder && stagedOutboundLeg
          ? stagedOutboundLeg.seats.map((s) => ({
            leg: 'ida' as const,
            segmentIndex: s.segmentIndex,
            seatNumber: s.seatNumber,
            companyName: stagedOutboundLeg.option.company.name,
          }))
          : []),
        ...selectedSeats.map((s) => ({
          leg: (isRoundTripOrder ? 'volta' : 'ida') as 'ida' | 'volta',
          segmentIndex: s.segmentIndex,
          seatNumber: s.seatNumber,
          companyName:
            seatMapData?.segments.find((seg) => seg.segmentIndex === s.segmentIndex)?.companyName ||
            selectedOptionForSeats?.company.name,
        })),
      ];

      const seatsSum = [
        ...(isRoundTripOrder && stagedOutboundLeg ? stagedOutboundLeg.seats : []),
        ...selectedSeats,
      ];
      const seatPriceSum = seatsSum.reduce((acc, s) => acc + Number(s.seatPrice || 0), 0);
      const taxPriceSum = seatsSum.reduce((acc, s) => acc + Number(s.taxPrice || 0), 0);
      const insurancePriceUnit = Number(primaryLegOption?.insurancePrice || 0);
      const insurancePriceSum = insuranceCount * insurancePriceUnit;

      const res = await executeRodoviarioCheckout({
        bookingId: createdBooking.id,
        email: buyerEmail.trim(),
        buyer: {
          name: buyerName.trim(),
          cpf: buyerCpf.trim(),
          phone: buyerPhone.trim(),
        },
        payment: {
          method: paymentMethod,
          ...(paymentMethod === 'creditCard'
            ? {
              cardNumber: cardNumber.trim(),
              holder: cardHolder.trim(),
              expiresAt: formattedExpiry || cardExpiresAt.trim(),
              securityCode: onlyDigits(cardCvv).slice(0, 4),
              installment: 1,
            }
            : {}),
        },
        includeCallbackUrl: Boolean(selectedOptionForSeats?.manualConfirmation),
        externalId: `NCT-${Date.now()}`,
        orderSummary: primaryLegOption
          ? {
            travelType: isRoundTripOrder ? 'roundtrip' : primaryLegOption.travelType,
            originName: primaryLegOption.from.name,
            destinationName: primaryLegOption.to.name,
            departureDate: primaryLegOption.departure.date,
            departureTime: primaryLegOption.departure.time.slice(0, 5),
            arrivalTime: primaryLegOption.arrival.time.slice(0, 5),
            returnDate: isRoundTripOrder ? returnDate : undefined,
            companyName:
              isRoundTripOrder &&
                selectedOptionForSeats &&
                stagedOutboundLeg?.option.company.name !== selectedOptionForSeats.company.name
                ? `${stagedOutboundLeg?.option.company.name} / ${selectedOptionForSeats.company.name}`
                : primaryLegOption.company.name,
            seatClass: primaryLegOption.seatClass,
            passengersCount,
            passengersNames: Array.from({ length: passengersCount }).map((_, idx) =>
              (passengersForm[idx]?.name || `Passageiro ${idx + 1}`).trim()
            ),
            seats: allLegSeats,
            seatPrice: seatPriceSum,
            taxPrice: taxPriceSum,
            insurancePrice: insurancePriceSum,
            totalPrice: seatPriceSum + taxPriceSum + insurancePriceSum,
          }
          : undefined,
      });

      setCompletedPurchase(res.purchase);
    } catch (err: any) {
      setCheckoutError(err.message || 'Não foi possível processar o pagamento. Verifique os dados e tente novamente.');
    } finally {
      setCheckoutLoading(false);
    }
  };

  const activeSegmentObj = useMemo(() => {
    if (!seatMapData) return null;
    return (
      seatMapData.segments.find((s) => s.segmentIndex === activeSegmentTab) ||
      seatMapData.segments[0] ||
      null
    );
  }, [seatMapData, activeSegmentTab]);

  const activeFloorObj = useMemo(() => {
    if (!activeSegmentObj) return null;
    return (
      activeSegmentObj.floors.find((f) => f.floorIndex === activeFloorTab) ||
      activeSegmentObj.floors[0] ||
      null
    );
  }, [activeSegmentObj, activeFloorTab]);

  const totalSelectedSeatsValue = useMemo(() => {
    const currentLegTotal = selectedSeats.reduce((acc, s) => acc + s.totalPrice, 0);
    const outboundStagedTotal =
      activeTripStep === 'inbound' && stagedOutboundLeg
        ? stagedOutboundLeg.seats.reduce((acc, s) => acc + s.totalPrice, 0)
        : 0;
    return currentLegTotal + outboundStagedTotal;
  }, [selectedSeats, activeTripStep, stagedOutboundLeg]);

  const selectedInsuranceTotal = useMemo(() => {
    const unitPrice = Number(selectedOptionForSeats?.insurancePrice || 0);
    if (unitPrice <= 0) return 0;
    const count = Array.from({ length: passengersCount }).filter(
      (_, idx) => (passengersForm[idx] || createEmptyPassenger()).includeInsurance
    ).length;
    return count * unitPrice;
  }, [passengersForm, passengersCount, selectedOptionForSeats?.insurancePrice]);

  const totalDisplayedValue = totalSelectedSeatsValue + selectedInsuranceTotal;

  const formatCountdownMmSs = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const requiredSegmentsCount = seatMapData?.segments.length || 1;
  const totalRequiredSelections = requiredSegmentsCount * passengersCount;
  const isAllSeatsSelected =
    (activeSegmentObj?.seatsLayout === 'quantity' && totalRequiredSelections > 0) ||
    (selectedSeats.length === totalRequiredSelections && totalRequiredSelections > 0);

  // Renderiza uma célula da matriz (poltrona, corredor ou cabine) reutilizada tanto na visão vertical (mobile) quanto horizontal (desktop)
  const renderSeatCell = (
    cell: SeatMatrixCell | undefined,
    colX: number,
    rowY: number,
    isVerticalMobile: boolean
  ) => {
    if (!activeSegmentObj || !activeFloorObj || !selectedOptionForSeats) return null;

    if (!cell || cell.type === 'corridor' || cell.type === 'empty') {
      return (
        <div
          key={`${colX}-${rowY}`}
          className={`${isVerticalMobile ? 'h-11' : 'h-9'} rounded-lg flex items-center justify-center text-[9px] font-mono text-slate-300 select-none`}
        >
          {!isVerticalMobile &&
            rowY === 2 &&
            colX === Math.floor(activeFloorObj.maxX / 2)
            ? 'CORREDOR'
            : isVerticalMobile && cell?.type === 'corridor'
              ? '·'
              : ''}
        </div>
      );
    }

    if (cell.type === 'driver' || cell.type === 'wc' || cell.type === 'stairs') {
      return (
        <div
          key={`${colX}-${rowY}`}
          className={`${isVerticalMobile ? 'h-11' : 'h-9'} rounded-lg bg-amber-50 text-amber-900 border border-amber-200 text-[9px] font-mono font-bold flex items-center justify-center select-none text-center px-1`}
          title={cell.label}
        >
          {cell.label}
        </div>
      );
    }

    const isSelected = selectedSeats.some(
      (s) =>
        s.segmentIndex === activeSegmentObj.segmentIndex &&
        s.seatNumber === cell.seatNumber
    );

    return (
      <button
        key={`${colX}-${rowY}`}
        type="button"
        disabled={cell.occupied}
        onClick={() =>
          handleToggleSeat(
            cell,
            activeSegmentObj.segmentIndex,
            activeFloorObj.floorIndex
          )
        }
        className={`${isVerticalMobile ? 'h-11 rounded-xl text-sm' : 'h-9 rounded-xl text-xs'
          } font-mono tabular-nums font-bold transition-all flex items-center justify-center ${cell.occupied
            ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
            : isSelected
              ? 'bg-[#C8102E] text-white border-2 border-[#C8102E] shadow-md scale-105 cursor-pointer ring-2 ring-red-200'
              : 'bg-white text-slate-800 border-2 border-emerald-600 hover:bg-emerald-50 cursor-pointer'
          }`}
        title={
          cell.occupied
            ? `Poltrona ${cell.seatNumber} Ocupada (${activeSegmentObj.companyName || selectedOptionForSeats.company.name})`
            : `Viação: ${activeSegmentObj.companyName || selectedOptionForSeats.company.name} · Poltrona ${cell.seatNumber} · ${formatBRL(
              cell.pricing?.totalPrice ??
              selectedOptionForSeats.pricing.totalPrice
            )}`
        }
      >
        {cell.seatNumber}
      </button>
    );
  };

  return (
    <div className="min-h-screen bg-[#E9EEF5] text-[#0F172A] font-sans selection:bg-[#C8102E] selection:text-white pt-24 sm:pt-28 pb-16 sm:pb-20">
      {/* =====================================================================
          TOP HEADER / BREADCRUMB
         ===================================================================== */}
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 md:px-12 lg:px-20 mb-5 sm:mb-6">
        <div className="flex items-center justify-center sm:justify-between flex-wrap gap-3 sm:gap-4 pb-4 sm:pb-5 border-b border-slate-300/80">
          <button
            onClick={onBackToHome}
            className="group flex items-center gap-2 text-slate-700 hover:text-[#C8102E] text-xs md:text-sm uppercase tracking-wider font-semibold transition-colors py-2 px-4 rounded-full bg-white hover:bg-red-50/60 border border-slate-300/90 shadow-xs cursor-pointer"
          >
            <ArrowLeft size={16} className="group-hover:-translate-x-1 transition-transform text-[#C8102E]" />
            Voltar para o site principal
          </button>

          <div className="flex items-center gap-2 sm:gap-3 text-xs font-mono text-slate-600 flex-wrap justify-center">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 bg-white border border-slate-300/90 px-3 py-1.5 rounded-full shadow-2xs">
              <Award size={14} className="text-[#DB8902]" />
              <span>NC Turismo · Desde 1989</span>
            </span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-full shadow-2xs">
              <ShieldCheck size={14} className="text-emerald-600" />
              <span>Compra Segura · +300 Viações Oficiais</span>
            </span>
          </div>
        </div>
      </div>

      {/* =====================================================================
          SEARCH-FIRST COMMERCIAL HEADER & SEARCH ENGINE CONSOLE
         ===================================================================== */}
      <section className="max-w-[1440px] mx-auto px-4 sm:px-6 md:px-12 lg:px-20 mb-6 sm:mb-8">
        <div className="relative rounded-3xl bg-white border border-slate-300/80 p-4 sm:p-7 lg:p-8 shadow-lg shadow-slate-900/5 overflow-visible">
          {/* Soft warm daylight radial highlights */}
          <div className="absolute top-0 right-0 w-96 h-96 bg-red-500/5 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute bottom-0 left-0 w-96 h-96 bg-amber-500/5 rounded-full blur-3xl pointer-events-none" />

          {/* COMPACT CONVERSION-FOCUSED HEADER (SEARCH BAR ABOVE THE FOLD) */}
          <div className="relative z-10 flex flex-col lg:flex-row lg:items-end justify-between gap-3.5 sm:gap-4 mb-5 text-center lg:text-left">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-red-50 border border-red-100 text-[11px] font-mono font-bold tracking-wider uppercase text-[#C8102E] mb-2.5">
                <Sparkles size={13} className="text-[#C8102E] shrink-0" />
                <span>Passagens Rodoviárias Oficiais • Sem Filas</span>
              </div>
              <h1 className="text-xl sm:text-3xl lg:text-[32px] font-bold tracking-tight text-slate-900 leading-[1.2]">
                Passagens de ônibus{' '}
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#C8102E] to-[#DB8902]">
                  para todo o Brasil
                </span>
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 mt-1.5 max-w-3xl mx-auto lg:mx-0">
                Compare preços, horários e viações. Escolha sua poltrona e viaje com a NC Turismo.
              </p>
            </div>

            <div className="flex items-center justify-center lg:justify-end flex-wrap gap-2 shrink-0">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200/80 text-xs font-semibold text-emerald-800">
                <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                Emissão imediata
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200/90 text-xs font-semibold text-slate-700">
                <Bus size={14} className="text-[#C8102E] shrink-0" />
                +300 Viações
              </span>
            </div>
          </div>

          {/* =================================================================
              SEARCH ENGINE BAR (HIGH-PROMINENCE LIGHT SURFACE)
             ================================================================= */}
          <form
            onSubmit={handleRunSearch}
            className="relative z-20 bg-[#F3F6FA] border border-slate-300/75 rounded-2xl p-4 sm:p-5 shadow-inner"
          >
            {/* Helper Guide + Clear Search Action */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 pb-3 mb-3.5 border-b border-slate-200/80 text-center sm:text-left">
              <p className="inline-flex items-center justify-center sm:justify-start gap-1.5 text-xs text-slate-600">
                <Info size={14} className="text-[#C8102E] shrink-0" />
                <span>
                  <strong className="text-slate-800 font-semibold">Como buscar:</strong>{' '}
                  digite a cidade ou rodoviária, selecione na lista e clique em{' '}
                  <strong className="text-slate-800 font-semibold">Buscar Passagens</strong>.
                </span>
              </p>

              {(originQuery || destinationQuery || returnDate) && (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-[#C8102E] hover:bg-red-50 border border-slate-200/90 hover:border-[#C8102E]/30 bg-white transition-all cursor-pointer shrink-0"
                >
                  <X size={13} />
                  <span>Limpar busca</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_44px_minmax(0,1.4fr)_175px_175px_176px] gap-3 items-end">
              {/* ORIGEM AUTOCOMPLETE */}
              <div className="relative min-w-0" ref={originRef}>
                <label className="block text-[11px] font-mono uppercase tracking-wider text-slate-600 font-bold mb-1.5 whitespace-nowrap">
                  Origem
                </label>
                <div className="relative">
                  <MapPin
                    size={16}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#C8102E] pointer-events-none"
                  />
                  <input
                    ref={originInputRef}
                    type="text"
                    value={originQuery}
                    onFocus={(e) => {
                      e.target.select();
                      setShowOriginDropdown(true);
                    }}
                    onChange={(e) => {
                      const nextValue = e.target.value;
                      setOriginQuery(nextValue);
                      if (!nextValue.trim()) {
                        setOriginStop(null);
                      }
                      setShowOriginDropdown(true);
                    }}
                    placeholder="Cidade ou rodoviária de origem"
                    className="w-full h-[46px] pl-10 pr-10 rounded-xl bg-white border border-slate-200/90 focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/15 focus:outline-none text-sm font-medium text-slate-900 placeholder-slate-400 transition-all shadow-2xs"
                  />
                  {originQuery && (
                    <button
                      type="button"
                      onClick={handleClearOrigin}
                      title="Limpar origem"
                      aria-label="Limpar origem"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-[#C8102E] hover:bg-red-50 transition-colors cursor-pointer"
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>

                {/* Origin Dropdown */}
                {showOriginDropdown && originSuggestions.length > 0 && (
                  <StopSuggestionsDropdown
                    suggestions={originSuggestions}
                    onSelect={handleSelectOrigin}
                    ariaLabel="Sugestões de origem"
                  />
                )}
              </div>

              {/* SWAP BUTTON */}
              <div className="md:col-span-2 lg:col-span-1 flex justify-center">
                <button
                  type="button"
                  onClick={handleSwapStops}
                  title="Inverter Origem e Destino"
                  className="w-full lg:w-[44px] h-[46px] rounded-xl bg-white hover:bg-red-50/60 border border-slate-200 hover:border-[#C8102E]/40 flex items-center justify-center text-slate-600 hover:text-[#C8102E] shadow-2xs transition-all cursor-pointer"
                >
                  <ArrowLeftRight size={17} />
                </button>
              </div>

              {/* DESTINO AUTOCOMPLETE */}
              <div className="relative min-w-0" ref={destinationRef}>
                <label className="block text-[11px] font-mono uppercase tracking-wider text-slate-600 font-bold mb-1.5 whitespace-nowrap">
                  Destino
                </label>
                <div className="relative">
                  <MapPin
                    size={16}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#DB8902] pointer-events-none"
                  />
                  <input
                    ref={destinationInputRef}
                    type="text"
                    value={destinationQuery}
                    onFocus={(e) => {
                      e.target.select();
                      setShowDestinationDropdown(true);
                    }}
                    onChange={(e) => {
                      const nextValue = e.target.value;
                      setDestinationQuery(nextValue);
                      if (!nextValue.trim()) {
                        setDestinationStop(null);
                      }
                      setShowDestinationDropdown(true);
                    }}
                    placeholder="Cidade ou rodoviária de destino"
                    className="w-full h-[46px] pl-10 pr-10 rounded-xl bg-white border border-slate-200/90 focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/15 focus:outline-none text-sm font-medium text-slate-900 placeholder-slate-400 transition-all shadow-2xs"
                  />
                  {destinationQuery && (
                    <button
                      type="button"
                      onClick={handleClearDestination}
                      title="Limpar destino"
                      aria-label="Limpar destino"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-[#C8102E] hover:bg-red-50 transition-colors cursor-pointer"
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>

                {/* Destination Dropdown */}
                {showDestinationDropdown && destinationSuggestions.length > 0 && (
                  <StopSuggestionsDropdown
                    suggestions={destinationSuggestions}
                    onSelect={handleSelectDestination}
                    ariaLabel="Sugestões de destino"
                  />
                )}
              </div>

              {/* DATA DE IDA */}
              <div className="min-w-0">
                <label className="block text-[11px] font-mono uppercase tracking-wider text-slate-600 font-bold mb-1.5 whitespace-nowrap">
                  Data de Ida
                </label>
                <div className="relative">
                  <Calendar
                    size={15}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                  />
                  <input
                    type="date"
                    min={getTodayDate()}
                    value={departureDate}
                    onChange={(e) => setDepartureDate(e.target.value)}
                    className="w-full h-[46px] pl-10 pr-3 rounded-xl bg-white border border-slate-200/90 focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/15 focus:outline-none text-sm font-mono tabular-nums font-medium text-slate-900 transition-all shadow-2xs"
                  />
                </div>
              </div>

              {/* DATA DE VOLTA (OPCIONAL) */}
              <div className="min-w-0">
                <label className="block text-[11px] font-mono uppercase tracking-wider text-slate-600 font-bold mb-1.5 whitespace-nowrap">
                  Volta (Opcional)
                </label>
                <div className="relative">
                  <Calendar
                    size={15}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                  />
                  <input
                    type="date"
                    min={departureDate || getTodayDate()}
                    value={returnDate}
                    onChange={(e) => setReturnDate(e.target.value)}
                    className="w-full h-[46px] pl-10 pr-3 rounded-xl bg-white border border-slate-200/90 focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/15 focus:outline-none text-sm font-mono tabular-nums font-medium text-slate-900 transition-all shadow-2xs"
                  />
                </div>
              </div>

              {/* BOTÃO BUSCAR */}
              <div className="md:col-span-2 lg:col-span-1">
                <button
                  type="submit"
                  disabled={outboundDirectLoading}
                  className="w-full h-[46px] rounded-xl bg-gradient-to-r from-[#C8102E] to-[#DB8902] hover:opacity-95 text-white font-bold text-xs uppercase tracking-[0.11em] flex items-center justify-center gap-2 shadow-md shadow-red-600/20 transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap px-4"
                >
                  {outboundDirectLoading ? (
                    <>
                      <RefreshCw size={15} className="animate-spin" />
                      <span>Buscando...</span>
                    </>
                  ) : (
                    <>
                      <Search size={16} />
                      <span>Buscar Passagens</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Conferência visual do trajeto selecionado quando houver nomes longos */}
            {((originStop?.name.length ?? 0) > 22 || (destinationStop?.name.length ?? 0) > 22) && (
              <div className="mt-3 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200/90 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-700 leading-snug">
                <span className="font-mono text-[10px] uppercase tracking-wider font-bold text-slate-500 shrink-0">
                  Trajeto selecionado:
                </span>
                <span className="font-semibold text-slate-900 break-words">
                  {originStop?.name || originQuery}
                </span>
                <ArrowRight size={13} className="text-[#C8102E] shrink-0" />
                <span className="font-semibold text-slate-900 break-words">
                  {destinationStop?.name || destinationQuery}
                </span>
              </div>
            )}

            {/* Secondary Search Controls Row */}
            <div className="mt-4 pt-3.5 border-t border-slate-200/80 flex flex-col lg:flex-row items-center justify-between gap-3.5 text-xs text-slate-600">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-4 sm:gap-5">
                {/* Toggle Conexões */}
                <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeConnections}
                    onChange={(e) => setIncludeConnections(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all relative peer-checked:bg-[#C8102E]" />
                  <span className="text-slate-700 font-medium">
                    Incluir viagens com conexão
                  </span>
                </label>

                {returnDate ? (
                  <button
                    type="button"
                    onClick={() => {
                      setReturnDate('');
                      setStagedOutboundLeg(null);
                      setActiveTripStep('outbound');
                    }}
                    className="text-xs text-[#C8102E] hover:underline font-medium cursor-pointer"
                  >
                    Limpar data de volta ({formatDateShort(returnDate)})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setReturnDate(getDefaultFutureDate(5))}
                    className="text-xs text-slate-700 hover:text-[#C8102E] underline decoration-slate-300 font-medium cursor-pointer"
                  >
                    + Adicionar Data de Volta
                  </button>
                )}
              </div>

              {/* Quick Popular Routes */}
              <div className="flex items-center justify-center sm:justify-start gap-2 flex-wrap">
                <span className="text-slate-500 font-mono uppercase text-[11px] font-semibold">
                  Rotas populares:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setOriginStop(FALLBACK_STOPS[0]);
                    setOriginQuery(FALLBACK_STOPS[0].name);
                    setDestinationStop(FALLBACK_STOPS[1]);
                    setDestinationQuery(FALLBACK_STOPS[1].name);
                  }}
                  className="text-xs text-[#C8102E] hover:underline font-bold cursor-pointer"
                >
                  Rio de Janeiro → São Paulo
                </button>
                <span className="text-slate-300">·</span>
                <button
                  type="button"
                  onClick={() => {
                    setOriginStop(FALLBACK_STOPS[3]); // CIT_53 Curitiba
                    setOriginQuery(FALLBACK_STOPS[3].name);
                    setDestinationStop(FALLBACK_STOPS[1]); // CIT_1 São Paulo
                    setDestinationQuery(FALLBACK_STOPS[1].name);
                  }}
                  className="text-xs text-slate-700 hover:text-[#C8102E] font-medium underline decoration-slate-300 cursor-pointer"
                >
                  Curitiba → São Paulo
                </button>
                <span className="text-slate-300">·</span>
                <button
                  type="button"
                  onClick={() => {
                    setOriginStop(FALLBACK_STOPS[1]); // CIT_1 São Paulo
                    setOriginQuery(FALLBACK_STOPS[1].name);
                    setDestinationStop(FALLBACK_STOPS[0]); // ROD_55 Rio
                    setDestinationQuery(FALLBACK_STOPS[0].name);
                  }}
                  className="text-xs text-slate-700 hover:text-[#C8102E] font-medium underline decoration-slate-300 cursor-pointer"
                >
                  São Paulo → Rio de Janeiro
                </button>
              </div>
            </div>

            {/* Validation Error Banner */}
            {validationError && (
              <div className="mt-4 p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-center gap-3 text-xs sm:text-sm text-red-800">
                <AlertCircle size={18} className="text-[#C8102E] shrink-0" />
                <span className="font-medium">{validationError}</span>
              </div>
            )}
          </form>

          {/* COMMERCIAL TRUST STRIP */}
          <div className="relative z-10 mt-4 grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
            <div className="flex items-center gap-3 px-3.5 py-2.5 sm:px-4 sm:py-3 rounded-xl bg-[#F3F6FA] border border-slate-200/90">
              <div className="w-9 h-9 rounded-lg bg-red-50 border border-red-100 flex items-center justify-center text-[#C8102E] shrink-0">
                <ShieldCheck size={17} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900">Bilhete Oficial e Seguro</p>
                <p className="text-[11px] text-slate-600 leading-snug">Emissão direta com +300 viações autorizadas</p>
              </div>
            </div>

            <div className="flex items-center gap-3 px-3.5 py-2.5 sm:px-4 sm:py-3 rounded-xl bg-[#F3F6FA] border border-slate-200/90">
              <div className="w-9 h-9 rounded-lg bg-amber-50 border border-amber-100 flex items-center justify-center text-[#DB8902] shrink-0">
                <Armchair size={17} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900">Mapa de Poltronas Real</p>
                <p className="text-[11px] text-slate-600 leading-snug">Escolha janela ou corredor antes do pagamento</p>
              </div>
            </div>

            <div className="flex items-center gap-3 px-3.5 py-2.5 sm:px-4 sm:py-3 rounded-xl bg-[#F3F6FA] border border-slate-200/90">
              <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-700 shrink-0">
                <Headphones size={17} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900">Suporte Humano NC Turismo</p>
                <p className="text-[11px] text-slate-600 leading-snug">Apoio comercial antes e depois do embarque</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          MAIN WORKSPACE: FULL-WIDTH CORPORATE BANNER + FILTERS + RESULTS
         ===================================================================== */}
      <section className="max-w-[1440px] mx-auto px-4 sm:px-6 md:px-12 lg:px-20">
        {/* CORPORATE BENEFITS FULL-WIDTH BANNER STRIP (NC TURISMO ID) */}
        <div className="mb-6 relative overflow-hidden rounded-2xl bg-[#0B0D13] border border-white/10 shadow-md shadow-slate-900/15">
          {/* Subtle NC brand glow & architectural wave lines */}
          <div
            className="absolute inset-0 pointer-events-none opacity-90"
            style={{
              background:
                'radial-gradient(circle at 10% 50%, rgba(200, 16, 46, 0.28), transparent 45%), radial-gradient(circle at 88% 50%, rgba(219, 137, 2, 0.18), transparent 45%)',
            }}
          />
          <div
            className="absolute inset-0 pointer-events-none opacity-[0.07]"
            style={{
              backgroundImage:
                'repeating-linear-gradient(-28deg, #DB8902 0px, #DB8902 1px, transparent 1px, transparent 18px)',
            }}
          />

          <div className="relative z-10 px-5 py-4 sm:px-7 sm:py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {/* Left: Title & Corporate Description */}
            <div className="text-center lg:text-left min-w-0 flex-1">
              <div className="text-base sm:text-lg lg:text-[20px] font-bold tracking-tight text-white leading-snug">
                Soluções para{' '}
                <span className="text-[#F5B041]">Viagens Corporativas &amp; Grupos</span>
              </div>
              <p className="mt-1 flex items-start lg:items-center justify-center lg:justify-start gap-1.5 text-xs sm:text-[13px] text-slate-300 leading-snug">
                <Building2 size={14} className="text-[#DB8902] shrink-0 mt-0.5 lg:mt-0" />
                <span>
                  Empresas cadastradas contam com faturamento centralizado, política de viagens e cupons mensais conforme elegibilidade.
                </span>
              </p>
            </div>

            {/* Center + Right: Benefit Icons + 24h Badge + CTA Button */}
            <div className="flex flex-col sm:flex-row items-center justify-center lg:justify-end gap-4 sm:gap-5 shrink-0">
              <div className="flex items-center gap-4">
                <span
                  title="Faturamento centralizado"
                  className="text-[#F5B041]/90 hover:text-[#F5B041] transition-colors"
                >
                  <Receipt size={18} />
                </span>
                <span
                  title="Política de viagens e governança"
                  className="text-[#F5B041]/90 hover:text-[#F5B041] transition-colors"
                >
                  <ShieldCheck size={18} />
                </span>
                <span
                  title="Cupons mensais conforme elegibilidade"
                  className="text-[#F5B041]/90 hover:text-[#F5B041] transition-colors"
                >
                  <Ticket size={18} />
                </span>

                <div className="h-5 w-px bg-white/15" />

                <div className="inline-flex items-center gap-1.5 text-white">
                  <Clock size={22} className="text-[#F5B041] shrink-0" />
                  <div className="leading-none text-left">
                    <span className="block text-[10px] font-medium text-slate-300">Suporte</span>
                    <span className="block text-sm font-extrabold font-mono tracking-tight">24h</span>
                  </div>
                </div>
              </div>

              {(onOpenBeneficios || onOpenDiagnosis) && (
                <button
                  type="button"
                  onClick={() => (onOpenBeneficios ? onOpenBeneficios() : onOpenDiagnosis?.())}
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-white/[0.04] hover:bg-gradient-to-r hover:from-[#C8102E] hover:to-[#DB8902] border border-[#DB8902]/70 hover:border-transparent text-[#F5B041] hover:text-white text-[11px] font-bold uppercase tracking-[0.1em] inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap shadow-xs"
                >
                  <span>Conhecer benefícios corporativos</span>
                  <ArrowRight size={13} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Round-Trip Step Tabs & Staged Outbound Banner (when returnDate is active) */}
        {returnDate && (
          <div className="mb-6 bg-white p-4 rounded-2xl border border-slate-300/80 shadow-sm shadow-slate-900/5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
              <div className="grid grid-cols-1 sm:flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setActiveTripStep('outbound')}
                  className={`w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer text-center ${activeTripStep === 'outbound'
                    ? 'bg-[#C8102E] text-white shadow-sm shadow-red-600/20'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                >
                  1. Viagem de Ida · {formatDateShort(departureDate)} (
                  {(outboundDirectRes?.options.length || 0) + (outboundConnRes?.options.length || 0)})
                </button>
                <ArrowRight size={16} className="hidden sm:block text-slate-400" />
                <button
                  type="button"
                  onClick={() => setActiveTripStep('inbound')}
                  className={`w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer text-center ${activeTripStep === 'inbound'
                    ? 'bg-[#C8102E] text-white shadow-sm shadow-red-600/20'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                >
                  2. Viagem de Volta · {formatDateShort(returnDate)} (
                  {(inboundDirectRes?.options.length || 0) + (inboundConnRes?.options.length || 0)})
                </button>
              </div>

              <span className="text-xs text-slate-500 text-center sm:text-left w-full sm:w-auto">
                Para compra de ida e volta, escolha primeiro as poltronas da ida e depois as da volta.
              </span>
            </div>

            {stagedOutboundLeg && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-950">
                <div className="flex items-center gap-2">
                  <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                  <span>
                    <strong>Ida Selecionada:</strong> {stagedOutboundLeg.option.company.name} (
                    {stagedOutboundLeg.option.departure.time.slice(0, 5)}) · Poltrona(s):{' '}
                    <strong className="font-mono">
                      {stagedOutboundLeg.seats.map((s) => s.seatNumber).join(', ')}
                    </strong>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStagedOutboundLeg(null);
                    setActiveTripStep('outbound');
                  }}
                  className="text-xs text-red-700 hover:underline font-semibold cursor-pointer"
                >
                  Alterar Ida
                </button>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-start">
          {/* =================================================================
              LEFT SIDEBAR: LOCAL FILTERS (COLLAPSIBLE ON MOBILE)
             ================================================================= */}
          <aside
            className={`${showMobileFilters ? 'block' : 'hidden'
              } lg:block lg:col-span-3 bg-white rounded-2xl border border-slate-300/80 p-5 shadow-sm shadow-slate-900/5`}
          >
            <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <SlidersHorizontal size={16} className="text-[#C8102E]" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-slate-900">
                  Filtros da Busca
                </h2>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={resetFilters}
                  className="text-xs text-[#C8102E] hover:underline font-medium cursor-pointer"
                >
                  Limpar
                </button>
                <button
                  type="button"
                  onClick={() => setShowMobileFilters(false)}
                  className="lg:hidden px-2.5 py-1 rounded-lg bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Fechar
                </button>
              </div>
            </div>

            {/* Filter 1: Tipo de Viagem (Direto vs Conexão) */}
            <div className="mb-6">
              <h3 className="text-xs font-mono uppercase tracking-wider text-slate-500 font-bold mb-2.5">
                Modalidade do Trecho
              </h3>
              <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl">
                {[
                  { id: 'all', label: 'Todas' },
                  { id: 'direct', label: 'Diretas' },
                  { id: 'connection', label: 'Conexões' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setTravelModeFilter(tab.id as TravelModeFilter)}
                    className={`py-1.5 px-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${travelModeFilter === tab.id
                      ? 'bg-white text-[#C8102E] shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                      }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Filter 2: Período de Saída */}
            <div className="mb-6">
              <h3 className="text-xs font-mono uppercase tracking-wider text-slate-500 font-bold mb-2.5">
                Horário de Embarque
              </h3>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'all', label: 'Qualquer horário', sub: '00h - 24h' },
                  { id: 'manha', label: 'Manhã', sub: '06h - 11h59' },
                  { id: 'tarde', label: 'Tarde', sub: '12h - 17h59' },
                  { id: 'noite', label: 'Noite', sub: '18h - 23h59' },
                  { id: 'madrugada', label: 'Madrugada', sub: '00h - 05h59' },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setTimePeriod(p.id as TimePeriodFilter)}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${timePeriod === p.id
                      ? 'border-[#C8102E] bg-red-50/50 text-slate-900'
                      : 'border-slate-200 hover:border-slate-300 text-slate-600 bg-white'
                      }`}
                  >
                    <div className="text-xs font-bold">{p.label}</div>
                    <div className="text-[10px] font-mono tabular-nums text-slate-400">{p.sub}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Filter 3: Classe de Poltrona */}
            {availableClasses.length > 0 && (
              <div className="mb-6">
                <h3 className="text-xs font-mono uppercase tracking-wider text-slate-500 font-bold mb-2.5">
                  Classe da Poltrona
                </h3>
                <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                  {availableClasses.map((cls) => {
                    const checked = selectedClasses.includes(cls);
                    return (
                      <label
                        key={cls}
                        className="flex items-center justify-between gap-2 text-xs text-slate-700 cursor-pointer select-none"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setSelectedClasses((prev) =>
                                checked ? prev.filter((c) => c !== cls) : [...prev, cls]
                              );
                            }}
                            className="rounded border-slate-300 text-[#C8102E] focus:ring-[#C8102E]"
                          />
                          <span className="font-medium">{cls}</span>
                        </div>
                        <span className="font-mono tabular-nums text-slate-400">
                          {combinedOptions.filter((o) => o.seatClass === cls).length}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Filter 4: Viação / Operadora */}
            {availableCompanies.length > 0 && (
              <div className="mb-6">
                <h3 className="text-xs font-mono uppercase tracking-wider text-slate-500 font-bold mb-2.5">
                  Viação Operadora
                </h3>
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {availableCompanies.map((comp) => {
                    const checked = selectedCompanies.includes(comp);
                    return (
                      <label
                        key={comp}
                        className="flex items-center justify-between gap-2 text-xs text-slate-700 cursor-pointer select-none"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setSelectedCompanies((prev) =>
                                checked ? prev.filter((c) => c !== comp) : [...prev, comp]
                              );
                            }}
                            className="rounded border-slate-300 text-[#C8102E] focus:ring-[#C8102E]"
                          />
                          <span className="font-medium truncate max-w-[160px]">{comp}</span>
                        </div>
                        <span className="font-mono tabular-nums text-slate-400">
                          {combinedOptions.filter((o) => o.company.name === comp).length}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Filter 5: Teto de Preço */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-mono uppercase tracking-wider text-slate-500 font-bold">
                  Preço Máximo
                </h3>
                <span className="text-xs font-mono tabular-nums font-bold text-[#C8102E]">
                  {formatBRL(maxPriceFilter)}
                </span>
              </div>
              <input
                type="range"
                min={20}
                max={highestOptionPrice}
                step={10}
                value={maxPriceFilter}
                onChange={(e) => setMaxPriceFilter(Number(e.target.value))}
                className="w-full accent-[#C8102E] cursor-pointer"
              />
            </div>
          </aside>

          {/* =================================================================
              RIGHT WORKSPACE: PROGRESSIVE RESULTS & SORT BAR
             ================================================================= */}
          <div className="lg:col-span-9 space-y-4">
            {/* Top Status & Sort Bar */}
            <div className="bg-white rounded-2xl border border-slate-300/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-4 shadow-sm shadow-slate-900/5">
              <div className="text-center sm:text-left">
                <div className="flex items-center justify-center sm:justify-start gap-2 flex-wrap">
                  <h2 className="text-sm sm:text-base font-bold text-slate-900">
                    {activeTripStep === 'outbound'
                      ? `${originStop?.name.split(',')[0] || 'Origem'} → ${destinationStop?.name.split(',')[0] || 'Destino'}`
                      : `${destinationStop?.name.split(',')[0] || 'Destino'} → ${originStop?.name.split(',')[0] || 'Origem'}`}
                  </h2>
                  <span className="text-slate-300">·</span>
                  <span className="text-xs font-mono tabular-nums text-slate-600 font-semibold">
                    {formatDateShort(activeTripStep === 'outbound' ? departureDate : returnDate)}
                  </span>
                </div>

                {/* Progressive loading status for direct vs connection */}
                <div className="text-xs text-slate-500 mt-1 flex items-center justify-center sm:justify-start gap-2 flex-wrap">
                  <span className="font-mono tabular-nums font-semibold text-slate-800">
                    {remainingResultsCount > 0
                      ? `Exibindo ${visibleOptions.length} de ${filteredAndSortedOptions.length} horários`
                      : `${filteredAndSortedOptions.length} horários exibidos`}
                  </span>
                  <span>·</span>
                  <span>
                    Diretas: <strong className="font-mono tabular-nums">{activeDirectRes?.options.length ?? 0}</strong>
                  </span>
                  {includeConnections && (
                    <>
                      <span>·</span>
                      <span>
                        Conexões:{' '}
                        {isConnLoading ? (
                          <span className="text-[#DB8902] font-mono">buscando...</span>
                        ) : (
                          <strong className="font-mono tabular-nums">{activeConnRes?.options.length ?? 0}</strong>
                        )}
                      </span>
                    </>
                  )}
                </div>

                {/* Indicador visual sutil para desktop (mouse) e mobile (seta) quando existem mais horários abaixo */}
                {remainingResultsCount > 0 && (
                  <button
                    type="button"
                    onClick={handleScrollToMoreResults}
                    className="mt-2.5 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-50/90 hover:bg-amber-100/80 border border-amber-200/90 text-xs font-semibold text-amber-950 transition-colors cursor-pointer"
                    title="Clique para ir até os demais horários disponíveis"
                  >
                    <Mouse size={14} className="hidden sm:block text-[#C8102E] shrink-0" />
                    <ChevronsDown
                      size={14}
                      className="text-[#C8102E] shrink-0 motion-safe:animate-bounce"
                    />
                    <span className="hidden sm:inline">
                      Role a página para ver mais{' '}
                      <strong className="font-mono tabular-nums">+{remainingResultsCount}</strong> horários abaixo
                    </span>
                    <span className="sm:hidden">
                      Deslize para ver mais{' '}
                      <strong className="font-mono tabular-nums">+{remainingResultsCount}</strong> horários
                    </span>
                  </button>
                )}
              </div>

              {/* Mobile Filter Toggle + Sort Dropdown */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full sm:w-auto shrink-0">
                <button
                  type="button"
                  onClick={() => setShowMobileFilters((prev) => !prev)}
                  className="lg:hidden inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 hover:bg-red-50/60 border border-slate-200 text-xs font-bold text-slate-800 cursor-pointer"
                >
                  <SlidersHorizontal size={14} className="text-[#C8102E]" />
                  <span>{showMobileFilters ? 'Ocultar Filtros' : 'Filtrar Horários e Viações'}</span>
                </button>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <span className="text-xs text-slate-500 font-medium whitespace-nowrap">Ordenar:</span>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortByOption)}
                    className="w-full sm:w-auto px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none focus:border-[#C8102E] cursor-pointer"
                  >
                    <option value="departure_asc">Horário de saída (mais cedo)</option>
                    <option value="price_asc">Menor preço total</option>
                    <option value="duration_asc">Menor tempo de viagem</option>
                    <option value="seats_desc">Maior disponibilidade de poltronas</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Error Banner */}
            {activeError && (
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <AlertCircle size={22} className="text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-bold">{activeError}</h3>
                    <p className="text-xs text-amber-800 mt-1">
                      Verifique os parâmetros selecionados ou tente novamente em instantes.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRunSearch()}
                  className="px-4 py-2.5 rounded-xl bg-[#C8102E] text-white text-xs font-bold uppercase tracking-wider shrink-0 hover:bg-[#a50d26] transition-colors cursor-pointer"
                >
                  Tentar Novamente
                </button>
              </div>
            )}

            {/* Loading Skeletons */}
            {isDirectLoading && (
              <div className="space-y-3">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="bg-white rounded-2xl border border-slate-300/80 p-6 animate-pulse flex flex-col md:flex-row justify-between gap-6 shadow-sm shadow-slate-900/5"
                  >
                    <div className="space-y-3 flex-1">
                      <div className="h-4 w-48 bg-slate-200 rounded" />
                      <div className="h-6 w-72 bg-slate-200 rounded" />
                      <div className="h-3 w-56 bg-slate-100 rounded" />
                    </div>
                    <div className="w-40 space-y-2">
                      <div className="h-7 w-28 bg-slate-200 rounded ml-auto" />
                      <div className="h-10 w-full bg-slate-200 rounded-xl" />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Empty State + Connection Availability Fallback */}
            {!isDirectLoading && !activeError && filteredAndSortedOptions.length === 0 && (
              <div className="bg-white rounded-2xl border border-slate-300/80 p-8 text-center space-y-4 shadow-sm shadow-slate-900/5">
                <div className="w-12 h-12 rounded-2xl bg-red-50 text-[#C8102E] flex items-center justify-center mx-auto">
                  <Bus size={24} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Nenhuma viagem encontrada com os filtros atuais
                  </h3>
                  <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                    Tente limpar os filtros laterais, habilitar viagens com conexão ou alterar a data da viagem.
                  </p>
                </div>

                {connectionSuggestions.length > 0 && (
                  <div className="max-w-lg mx-auto p-4 rounded-xl bg-slate-50 border border-slate-200 text-left">
                    <div className="text-xs font-mono uppercase text-slate-500 font-bold mb-2">
                      Sugestões de Conexão Viáveis
                    </div>
                    <div className="space-y-2">
                      {connectionSuggestions.map((sug) => (
                        <div
                          key={sug.stopId}
                          className="flex items-center justify-between text-xs text-slate-700 bg-white p-2.5 rounded-lg border border-slate-200"
                        >
                          <span>
                            Conexão via <strong>{sug.stopName}</strong>
                          </span>
                          <span className="font-mono tabular-nums text-slate-500">
                            Espera ~{sug.estimatedWaitMinutes} min · {sug.firstLegCount} saídas
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="px-5 py-2.5 rounded-xl bg-[#C8102E] text-white text-xs font-bold uppercase tracking-wider hover:bg-[#a50d26] transition-colors cursor-pointer"
                  >
                    Restaurar Todos os Horários
                  </button>
                </div>
              </div>
            )}

            {/* ===============================================================
                TRIP OPTION CARDS (PAGINAÇÃO SUTIL INICIAL DE 5 RESULTADOS)
               =============================================================== */}
            <div className="space-y-3.5">
              {visibleOptions.map((option) => {
                const isConn = option.travelType === 'connection';
                const isManual = Boolean(option.manualConfirmation);
                return (
                  <article
                    key={option.optionId}
                    className="bg-white rounded-2xl border border-slate-300/80 hover:border-[#C8102E]/45 p-4 sm:p-6 shadow-sm shadow-slate-900/5 hover:shadow-md transition-all overflow-hidden"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 lg:gap-6">
                      {/* Left Column: Company + Route Timeline */}
                      <div className="flex-1 space-y-3.5 sm:space-y-4 min-w-0">
                        {/* Top metadata row with Prominent Operator (Viação) Identification */}
                        <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-xs">
                          <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-red-50/90 border border-[#C8102E]/25 text-slate-900 shadow-2xs">
                            <span className="w-5 h-5 sm:w-6 sm:h-6 rounded-lg bg-[#C8102E] text-white flex items-center justify-center shrink-0 shadow-2xs">
                              <Bus size={13} />
                            </span>
                            <span className="text-xs tracking-tight">
                              <span className="text-slate-600 font-semibold">Viação:</span>{' '}
                              <strong className="text-[#C8102E] font-extrabold uppercase">
                                {option.company.name}
                              </strong>
                            </span>
                          </span>

                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200/90 text-xs font-bold text-slate-700">
                            <Armchair size={13} className="text-[#DB8902] shrink-0" />
                            <span>{option.seatClass}</span>
                          </span>

                          <span
                            className={`px-2.5 py-1 rounded-lg font-mono text-[11px] uppercase font-bold border ${isConn
                              ? 'bg-amber-50 text-[#DB8902] border-amber-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              }`}
                          >
                            {isConn ? 'Com Conexão' : 'Viagem Direta'}
                          </span>

                          {option.withBPE !== undefined && (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono text-[11px] font-bold border ${
                                option.withBPE
                                  ? 'bg-sky-50 text-sky-800 border-sky-200'
                                  : 'bg-slate-50 text-slate-600 border-slate-200'
                              }`}
                              title={
                                option.withBPE
                                  ? 'Bilhete de Passagem Eletrônico: embarque direto no ônibus sem passar no guichê'
                                  : 'Necessária retirada do bilhete no guichê da viação antes do embarque'
                              }
                            >
                              <Ticket size={11} className="shrink-0" />
                              <span>{option.withBPE ? 'Embarque direto (BPE)' : 'Retirada no guichê'}</span>
                            </span>
                          )}
                          {isManual && (
                            <span className="px-2 py-0.5 rounded-md font-mono text-[11px] font-bold bg-amber-50 text-amber-900 border border-amber-200">
                              Confirmação sob consulta
                            </span>
                          )}
                          {option.insurancePrice !== undefined && option.insurancePrice > 0 && (
                            <span className="text-slate-600 font-mono text-[11px] bg-slate-50 px-2 py-0.5 rounded border border-slate-200">
                              Seguro opcional: {formatBRL(option.insurancePrice)}
                            </span>
                          )}
                        </div>

                        {/* Timeline Row (3-col scannable horizontal on Mobile + 7-col on sm+) */}
                        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:grid-cols-7 gap-2.5 sm:gap-4 items-center bg-slate-50/70 sm:bg-transparent rounded-xl p-3 sm:p-0 border border-slate-100 sm:border-0">
                          {/* Departure */}
                          <div className="sm:col-span-2 min-w-0">
                            <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 leading-tight">
                              {option.departure.time.slice(0, 5)}
                            </div>
                            <div className="text-xs font-medium text-slate-700 leading-snug break-words mt-0.5">
                              {option.from.name}
                            </div>
                          </div>

                          {/* Duration & Connector Line */}
                          <div className="sm:col-span-3 flex flex-col items-center justify-center min-w-[82px] sm:min-w-0">
                            <div className="text-[11px] sm:text-xs font-mono tabular-nums text-slate-600 font-semibold mb-1 flex items-center gap-1 whitespace-nowrap">
                              <Clock size={12} className="text-[#C8102E] shrink-0" />
                              <span>{option.durationLabel}</span>
                            </div>
                            <div className="w-full flex items-center gap-1">
                              <span className="w-2 h-2 rounded-full bg-slate-300 shrink-0" />
                              <div className="flex-1 h-[2px] bg-slate-200 relative">
                                {isConn && (
                                  <span
                                    title="Parada de Conexão"
                                    className="w-2.5 h-2.5 rounded-full bg-[#DB8902] border-2 border-white absolute left-1/2 -translate-x-1/2 -top-[4px]"
                                  />
                                )}
                              </div>
                              <span className="w-2 h-2 rounded-full bg-[#C8102E] shrink-0" />
                            </div>
                            <div className="text-[11px] text-emerald-700 font-bold mt-1 font-mono tabular-nums text-center whitespace-nowrap">
                              {option.availableSeats} livres
                            </div>
                          </div>

                          {/* Arrival */}
                          <div className="sm:col-span-2 text-right min-w-0">
                            <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 leading-tight">
                              {option.arrival.time.slice(0, 5)}
                            </div>
                            <div className="text-xs font-medium text-slate-700 leading-snug break-words mt-0.5">
                              {option.to.name}
                            </div>
                          </div>
                        </div>

                        {/* Connection Details Sub-bar if connection */}
                        {isConn && option.connectionInfo && (
                          <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/80 text-xs text-amber-950 space-y-1.5">
                            <div className="font-semibold flex items-center gap-1.5">
                              <GitBranch size={14} className="text-amber-700 shrink-0" />
                              <span>
                                Conexão em {option.connectionInfo.connectionStopName} · Espera:{' '}
                                <strong className="font-mono tabular-nums">
                                  {option.connectionInfo.waitingMinutes} min
                                </strong>
                              </span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-amber-900/90 font-mono tabular-nums">
                              {option.connectionInfo.segments.map((seg) => (
                                <div key={seg.segmentIndex} className="flex items-start gap-1.5">
                                  <Bus size={12} className="text-[#C8102E] shrink-0 mt-0.5" />
                                  <span>
                                    Trecho {seg.segmentIndex}: {seg.departure.time} → {seg.arrival.time} (
                                    <strong>Viação: {seg.company.name}</strong> · {seg.seatClass})
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Right Column: Price Breakdown & Seat Map Trigger */}
                      <div className="lg:w-60 lg:border-l lg:border-slate-100 lg:pl-6 pt-3.5 border-t border-slate-100 lg:border-t-0 lg:pt-0 flex flex-col sm:flex-row lg:flex-col items-center sm:items-center lg:items-end justify-between gap-3.5 sm:gap-4">
                        <div className="text-center sm:text-left lg:text-right">
                          {option.pricing.originalPrice && (
                            <div className="text-xs font-mono tabular-nums text-slate-400 line-through">
                              {formatBRL(option.pricing.originalPrice)}
                            </div>
                          )}
                          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                            {formatBRL(option.pricing.totalPrice)}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-500">
                            Tarifa {formatBRL(option.pricing.seatPrice)} + Taxas {formatBRL(option.pricing.taxPrice)}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleOpenSeatMap(option)}
                          className="w-full sm:w-auto lg:w-full px-5 py-3 rounded-xl bg-gradient-to-r from-[#C8102E] to-[#DB8902] hover:opacity-95 text-white text-xs font-bold uppercase tracking-wider flex flex-col items-center justify-center gap-0.5 shadow-sm shadow-red-600/20 transition-all cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            <Armchair size={15} />
                            <span>Selecionar Poltronas</span>
                          </span>
                          <span className="text-[10px] font-mono font-semibold text-white/90 normal-case tracking-normal">
                            Viação: {option.company.name}
                          </span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}

              {/* Conector visual + Bloco intuitivo "Ver mais" com barra de progresso */}
              {filteredAndSortedOptions.length > INITIAL_VISIBLE_RESULTS && (
                <div ref={loadMoreSectionRef} className="pt-1 space-y-2.5">
                  {remainingResultsCount > 0 && (
                    <div className="flex flex-col items-center justify-center gap-1 text-slate-500 py-1">
                      <span className="w-px h-3 bg-gradient-to-b from-slate-200 to-slate-400" />
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-slate-200 text-[11px] font-medium text-slate-600 shadow-2xs">
                        <Mouse size={12} className="hidden sm:block text-[#C8102E] shrink-0" />
                        <ChevronsDown
                          size={13}
                          className="text-[#C8102E] shrink-0 motion-safe:animate-bounce"
                        />
                        <span>
                          Mais{' '}
                          <strong className="font-mono tabular-nums text-slate-900">
                            {remainingResultsCount}
                          </strong>{' '}
                          {remainingResultsCount === 1 ? 'horário disponível' : 'horários disponíveis'} abaixo
                        </span>
                      </span>
                    </div>
                  )}

                  <div className="bg-white/95 rounded-2xl border border-slate-300/80 px-4 py-4 sm:px-5 space-y-3 shadow-sm">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <span className="text-slate-700 text-center sm:text-left font-medium">
                        Mostrando{' '}
                        <strong className="font-mono tabular-nums text-slate-900">
                          {visibleOptions.length}
                        </strong>{' '}
                        de{' '}
                        <strong className="font-mono tabular-nums text-slate-900">
                          {filteredAndSortedOptions.length}
                        </strong>{' '}
                        horários encontrados
                        {remainingResultsCount > 0 && (
                          <span className="text-slate-500">
                            {' '}
                            · faltam{' '}
                            <strong className="font-mono tabular-nums text-[#C8102E]">
                              +{remainingResultsCount}
                            </strong>
                          </span>
                        )}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 text-center sm:text-right">
                        {Math.round(
                          (visibleOptions.length / Math.max(1, filteredAndSortedOptions.length)) * 100
                        )}
                        % carregado
                      </span>
                    </div>

                    {/* Barra de progresso discreta */}
                    <div
                      className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden border border-slate-200/70"
                      aria-hidden="true"
                    >
                      <div
                        className="h-full bg-gradient-to-r from-[#C8102E] to-[#DB8902] rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round(
                              (visibleOptions.length / Math.max(1, filteredAndSortedOptions.length)) * 100
                            )
                          )}%`,
                        }}
                      />
                    </div>

                    <div className="flex flex-col sm:flex-row items-center justify-center sm:justify-between gap-2.5 pt-0.5">
                      {remainingResultsCount > 0 ? (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setVisibleResultsCount((prev) => prev + RESULTS_PAGE_STEP)
                            }
                            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-[#C8102E] text-white text-xs font-bold tracking-wide transition-colors cursor-pointer shadow-xs"
                          >
                            <ChevronsDown size={15} className="shrink-0" />
                            <span>
                              Mostrar mais {nextResultsBatchCount}{' '}
                              {nextResultsBatchCount === 1 ? 'horário' : 'horários'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setVisibleResultsCount(filteredAndSortedOptions.length)}
                            className="text-xs font-semibold text-slate-600 hover:text-[#C8102E] underline decoration-slate-300 px-3 py-1.5 cursor-pointer transition-colors"
                          >
                            Ver todos os {filteredAndSortedOptions.length} horários
                          </button>
                        </>
                      ) : (
                        <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1.5">
                            <CheckCircle2 size={14} className="shrink-0" />
                            <span>Todos os {filteredAndSortedOptions.length} horários estão visíveis</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setVisibleResultsCount(INITIAL_VISIBLE_RESULTS)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200/80 border border-slate-300/90 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                          >
                            <span>Recolher para os 5 primeiros</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          INSTITUTIONAL CREDIBILITY & SECURITY FOOTER (OFFICIAL BADGES)
         ===================================================================== */}
      <footer className="max-w-[1440px] mx-auto px-4 sm:px-6 md:px-12 lg:px-20 mt-10">
        <div className="bg-white rounded-3xl border border-slate-300/80 p-5 sm:p-7 shadow-sm shadow-slate-900/5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pb-5 border-b border-slate-200/80">
            {/* Coluna 1: Credibilidade Institucional */}
            <div className="space-y-3 text-center md:text-left">
              <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 font-bold">
                Credibilidade Institucional
              </div>
              <div className="flex flex-wrap items-center justify-center md:justify-start gap-2.5">
                {INSTITUTIONAL_LOGOS.map((logo) => (
                  <InstitutionalLogoBadge key={logo.id} src={logo.src} alt={logo.alt} />
                ))}
                <span className="inline-flex items-center gap-1.5 h-10 px-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-slate-900">
                  <Award size={14} className="text-[#DB8902] shrink-0" />
                  <span>Desde 1989</span>
                </span>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Selos exibidos em caráter institucional conforme aplicabilidade e regularidade vigente de cada registro (Cadastur / Ministério do Turismo; IATA aplicável à intermediação aérea).
              </p>
            </div>

            {/* Coluna 2: Segurança & Proteção de Dados */}
            <div className="space-y-3 text-center md:text-left">
              <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 font-bold">
                Segurança &amp; Proteção na Compra
              </div>
              <div className="flex flex-wrap items-center justify-center md:justify-start gap-2.5">
                <span className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-900">
                  <ShieldCheck size={16} className="text-emerald-600 shrink-0" />
                  <span>Conexão Segura SSL / HTTPS</span>
                </span>
                <span className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800">
                  <Lock size={15} className="text-[#C8102E] shrink-0" />
                  <span>Padrão PCI-DSS &amp; LGPD</span>
                </span>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Transações processadas com criptografia de ponta a ponta e sem retenção local de dados completos de cartão ou CVV.
              </p>
            </div>
          </div>

          <div className="pt-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-center sm:text-left text-xs text-slate-600">
            <div className="font-bold text-slate-900">
              NC Turismo — Desde 1989{' '}
              <span className="font-normal text-slate-500">
                · Tecnologia, experiência e atendimento especializado.
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-500">
              N C TURISMO LTDA. · CNPJ 81.102.709/0001-08 · Curitiba/PR
            </div>
          </div>
        </div>
      </footer>

      {/* =====================================================================
          STAGE C: 2D MULTI-FLOOR SEAT MAP + BOOKING & CHECKOUT
         ===================================================================== */}
      {selectedOptionForSeats && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Mapa de Poltronas e Reserva"
        >
          <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-6xl w-full h-[94dvh] sm:h-auto sm:max-h-[90vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-200">
            {/* Modal Header with High-Visibility Bus Operator Banner & Fixed Top-Right Close */}
            <div className="shrink-0 bg-gradient-to-r from-slate-50 via-white to-red-50/40 text-slate-900 px-4 py-3.5 sm:px-6 sm:py-5 border-b border-slate-200">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-[11px] sm:text-xs font-mono uppercase tracking-wider text-[#C8102E] font-bold flex-wrap">
                    <span>
                      {activeTripStep === 'outbound' ? 'Trecho de Ida' : 'Trecho de Volta'} ·{' '}
                      {createdBooking ? 'Checkout Seguro' : 'Mapa de Poltronas'}
                    </span>
                    {selectedOptionForSeats.manualConfirmation && (
                      <span className="px-2 py-0.5 rounded text-[10px] bg-amber-50 text-amber-900 border border-amber-200">
                        Sob consulta
                      </span>
                    )}
                  </div>

                  <h3 className="text-sm sm:text-xl font-bold text-slate-900 leading-snug">
                    {selectedOptionForSeats.from.name} → {selectedOptionForSeats.to.name}
                  </h3>
                </div>

                <button
                  type="button"
                  onClick={handleCloseSeatMap}
                  className="p-2 sm:p-2.5 rounded-xl bg-slate-100 hover:bg-red-50 text-slate-600 hover:text-[#C8102E] border border-slate-200 transition-colors cursor-pointer shrink-0"
                  aria-label="Fechar mapa de poltronas"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Compact Operator + Schedule Badges */}
              <div className="mt-3 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-gradient-to-r from-[#C8102E] to-[#a50d26] text-white shadow-xs min-w-0">
                  <Bus size={16} className="text-white shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[9px] sm:text-[10px] font-mono uppercase tracking-wider text-red-100 font-semibold leading-none">
                      Operadora
                    </div>
                    <div className="text-xs sm:text-sm font-extrabold truncate leading-tight mt-0.5">
                      Viação: {activeSegmentObj?.companyName || selectedOptionForSeats.company.name}
                    </div>
                  </div>
                </div>

                <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200/90 text-slate-900 min-w-0">
                  <Armchair size={16} className="text-[#DB8902] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[9px] sm:text-[10px] font-mono uppercase tracking-wider text-amber-800 font-semibold leading-none">
                      Classe &amp; Horário
                    </div>
                    <div className="text-xs sm:text-sm font-bold text-slate-900 truncate leading-tight mt-0.5">
                      {selectedOptionForSeats.seatClass} ·{' '}
                      <span className="font-mono">
                        {(activeSegmentObj?.departureTime || selectedOptionForSeats.departure.time).slice(0, 5)}–
                        {(activeSegmentObj?.arrivalTime || selectedOptionForSeats.arrival.time).slice(0, 5)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-6 flex-1 overflow-y-auto bg-white">
              {seatMapLoading && (
                <div className="py-16 text-center space-y-3">
                  <RefreshCw size={28} className="animate-spin text-[#C8102E] mx-auto" />
                  <p className="text-sm font-medium text-slate-600">
                    Consultando mapa de poltronas disponíveis ({selectedOptionForSeats.company.name})...
                  </p>
                </div>
              )}

              {seatMapError && (
                <div className="p-5 sm:p-6 rounded-2xl bg-red-50 border border-red-200 text-red-900 flex items-center gap-3">
                  <AlertCircle size={20} className="text-red-600 shrink-0" />
                  <div className="text-xs sm:text-sm">{seatMapError}</div>
                </div>
              )}

              {!seatMapLoading && !seatMapError && seatMapData && activeSegmentObj && (
                <div className="space-y-5">
                  {/* Indicador de Fluxo: Etapa 1 (Poltronas & Passageiro) -> Etapa 2 (Checkout Seguro) */}
                  <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-slate-50 border border-slate-200/90">
                    <div className="flex items-center gap-2 sm:gap-3 text-xs font-semibold">
                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border transition-colors ${
                          !createdBooking
                            ? 'bg-[#C8102E] text-white border-[#C8102E]'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        }`}
                      >
                        {createdBooking ? <Check size={13} /> : <span className="font-mono">1</span>}
                        <span>Poltronas &amp; Passageiro</span>
                      </span>
                      <ArrowRight size={14} className="text-slate-400 shrink-0" />
                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border transition-colors ${
                          createdBooking
                            ? 'bg-[#C8102E] text-white border-[#C8102E]'
                            : 'bg-white text-slate-500 border-slate-200'
                        }`}
                      >
                        <span className="font-mono">2</span>
                        <span>Pagamento Seguro (Checkout)</span>
                      </span>
                    </div>

                    {createdBooking && !completedPurchase && (
                      <button
                        type="button"
                        onClick={() => releaseActiveBooking(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer transition-colors"
                      >
                        <ArrowLeft size={13} />
                        <span>Voltar para poltronas e dados</span>
                      </button>
                    )}
                  </div>

                  {!createdBooking ? (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
                      {/* Left 7 Cols: Segment Selector + Floor Selector + 2D Vehicle Matrix */}
                      <div className="lg:col-span-7 space-y-3.5 sm:space-y-4">
                    {/* Prominent Operator Identification Bar (Desktop - keeps mobile clean & compact above the fold) */}
                    <div className="hidden sm:flex p-4 rounded-2xl bg-gradient-to-r from-red-50/90 via-white to-amber-50/60 border-2 border-[#C8102E]/25 shadow-xs flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-2xl bg-[#C8102E] text-white flex items-center justify-center shrink-0 shadow-sm shadow-red-600/20">
                          <Bus size={22} />
                        </div>
                        <div>
                          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 font-bold">
                            Você está selecionando poltronas no ônibus da
                          </div>
                          <div className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2 flex-wrap">
                            <span>
                              Viação:{' '}
                              <span className="text-[#C8102E] underline decoration-[#C8102E]/30 underline-offset-4">
                                {activeSegmentObj.companyName || selectedOptionForSeats.company.name}
                              </span>
                            </span>
                            <span className="text-xs font-mono font-bold px-2.5 py-0.5 rounded-lg bg-white border border-slate-200 text-slate-700">
                              {selectedOptionForSeats.seatClass}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="sm:text-right flex sm:flex-col items-center sm:items-end justify-between border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-200/80">
                        <span className="text-[11px] font-mono uppercase text-slate-500 font-semibold">
                          Embarque → Chegada
                        </span>
                        <span className="text-sm font-mono font-bold text-slate-900">
                          {(activeSegmentObj.departureTime || selectedOptionForSeats.departure.time).slice(0, 5)} →{' '}
                          {(activeSegmentObj.arrivalTime || selectedOptionForSeats.arrival.time).slice(0, 5)}
                        </span>
                      </div>
                    </div>

                    {/* Segment Tabs (for Connections with `|`) */}
                    {seatMapData.segments.length > 1 && (
                      <div className="space-y-2">
                        <div className="text-xs font-mono uppercase tracking-wider text-slate-500 font-bold text-center sm:text-left">
                          1. Escolha as Poltronas dos 2 Trechos da Conexão
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {seatMapData.segments.map((seg) => {
                            const segSelectedCount = selectedSeats.filter(
                              (s) => s.segmentIndex === seg.segmentIndex
                            ).length;
                            const isCurrent = activeSegmentTab === seg.segmentIndex;
                            return (
                              <button
                                key={seg.segmentIndex}
                                type="button"
                                onClick={() => {
                                  setActiveSegmentTab(seg.segmentIndex);
                                  setActiveFloorTab(seg.floors[0]?.floorIndex ?? 0);
                                }}
                                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${isCurrent
                                  ? 'border-[#C8102E] bg-red-50/40 text-slate-900 shadow-2xs'
                                  : 'border-slate-200 hover:border-slate-300 text-slate-600 bg-white'
                                  }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-bold">{seg.segmentLabel}</span>
                                  <span className="text-[11px] font-mono tabular-nums font-bold px-2 py-0.5 rounded bg-[#C8102E] text-white">
                                    {segSelectedCount}/{passengersCount}
                                  </span>
                                </div>
                                <div className="text-xs text-slate-800 mt-1.5 font-bold flex items-center gap-1.5">
                                  <Bus size={13} className="text-[#C8102E] shrink-0" />
                                  <span>Viação: {seg.companyName}</span>
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                                  {selectedOptionForSeats.seatClass} · {seg.departureTime} → {seg.arrivalTime}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Floor Tabs (Double Decker Piso 1 / Piso 2) */}
                    {activeSegmentObj.floors.length > 1 && (
                      <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 sm:gap-4">
                        <div className="flex items-center gap-2">
                          <Layers size={15} className="text-[#C8102E]" />
                          <span className="text-xs font-mono uppercase tracking-wider text-slate-500 font-bold">
                            Andar do Ônibus ({activeSegmentObj.companyName}):
                          </span>
                        </div>
                        <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200 w-full sm:w-auto justify-center">
                          {activeSegmentObj.floors.map((fl) => (
                            <button
                              key={fl.floorIndex}
                              type="button"
                              onClick={() => setActiveFloorTab(fl.floorIndex)}
                              className={`flex-1 sm:flex-initial px-4 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${activeFloorTab === fl.floorIndex
                                ? 'bg-[#C8102E] text-white shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                                }`}
                            >
                              {fl.floorLabel}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Legend (Centralized & 1-Row Compact on Mobile) */}
                    <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center justify-items-center sm:justify-between gap-2 sm:gap-4 text-[11px] sm:text-xs text-slate-700 bg-slate-50 px-3 py-2.5 sm:px-4 sm:py-3 rounded-xl border border-slate-200">
                      <div className="flex items-center gap-1.5 sm:gap-2">
                        <span className="w-6 h-6 rounded-lg bg-white border-2 border-emerald-600 text-emerald-700 font-mono text-[10px] font-bold inline-flex items-center justify-center shadow-2xs shrink-0">
                          01
                        </span>
                        <span className="font-semibold">Livre</span>
                      </div>
                      <div className="flex items-center gap-1.5 sm:gap-2">
                        <span className="w-6 h-6 rounded-lg bg-[#C8102E] border-2 border-[#C8102E] text-white font-mono text-[10px] font-bold inline-flex items-center justify-center shadow-2xs shrink-0">
                          ✓
                        </span>
                        <span className="font-semibold text-[#C8102E]">Selecionada</span>
                      </div>
                      <div className="flex items-center gap-1.5 sm:gap-2">
                        <span className="w-6 h-6 rounded-lg bg-slate-200 border border-slate-300 text-slate-400 font-mono text-[10px] font-bold inline-flex items-center justify-center shrink-0">
                          X
                        </span>
                        <span className="text-slate-500 font-medium">Ocupada</span>
                      </div>
                    </div>

                    {/* Quantity Layout Fallback or Dual-Orientation 2D Matrix */}
                    {activeSegmentObj.seatsLayout === 'quantity' ? (
                      <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-3">
                        <Info size={24} className="text-slate-600 mx-auto" />
                        <h4 className="text-sm font-bold text-slate-900">
                          Alocação por Quantidade (Sem Poltrona Numerada)
                        </h4>
                        <p className="text-xs text-slate-600 max-w-md mx-auto">
                          A <strong>Viação: {activeSegmentObj.companyName || selectedOptionForSeats.company.name}</strong> opera este trecho com{' '}
                          <strong className="font-mono tabular-nums">
                            {activeSegmentObj.availableQuantity ?? 20} lugares disponíveis
                          </strong>
                          . O assento é escolhido diretamente no embarque.
                        </p>
                      </div>
                    ) : (
                      activeFloorObj && (
                        <>
                          {/* VISÃO VERTICAL NO MOBILE (FRENTE NO TOPO -> FUNDO EMBAIXO, SEM CORTE HORIZONTAL) */}
                          <div className="md:hidden bg-slate-50 rounded-3xl p-3.5 border border-slate-200">
                            <div className="max-w-[330px] mx-auto space-y-3">
                              {/* Cabin Top Header */}
                              <div className="flex flex-col items-center justify-center gap-1.5 text-center px-3 py-2.5 rounded-xl bg-white border border-slate-200/90 shadow-2xs">
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider font-bold text-slate-800">
                                  <Bus size={14} className="text-[#C8102E]" />
                                  <span>↑ Frente do Ônibus (Motorista)</span>
                                </span>
                                <span className="text-[10px] font-mono font-bold uppercase text-[#C8102E] bg-red-50 px-2.5 py-0.5 rounded-md border border-red-200/70">
                                  {activeFloorObj.floorLabel}
                                </span>
                              </div>

                              {/* Vertical Coach Interior */}
                              <div className="bg-white rounded-2xl p-3 border border-slate-200 shadow-2xs space-y-2">
                                {activeFloorObj.maxY === 4 && (
                                  <div
                                    className="grid gap-1.5 items-center text-[9px] font-mono uppercase tracking-wider text-slate-400 text-center pb-1.5 border-b border-slate-100"
                                    style={{ gridTemplateColumns: '1fr 1fr 20px 1fr 1fr' }}
                                  >
                                    <span>Janela</span>
                                    <span>Corredor</span>
                                    <span />
                                    <span>Corredor</span>
                                    <span>Janela</span>
                                  </div>
                                )}

                                {Array.from({ length: activeFloorObj.maxX + 1 }).map((_, rowX) => (
                                  <div
                                    key={rowX}
                                    className="grid gap-1.5 items-center"
                                    style={{
                                      gridTemplateColumns:
                                        activeFloorObj.maxY === 4
                                          ? '1fr 1fr 20px 1fr 1fr'
                                          : `repeat(${activeFloorObj.maxY + 1}, minmax(0, 1fr))`,
                                    }}
                                  >
                                    {Array.from({ length: activeFloorObj.maxY + 1 }).map((__, colY) => {
                                      const cell = activeFloorObj.cells.find(
                                        (c) => c.position.x === rowX && c.position.y === colY
                                      );
                                      return renderSeatCell(cell, rowX, colY, true);
                                    })}
                                  </div>
                                ))}
                              </div>

                              <div className="text-center text-[10px] font-mono uppercase tracking-wider text-slate-400 font-semibold">
                                ↓ Fundo do Veículo
                              </div>
                            </div>
                          </div>

                          {/* VISÃO HORIZONTAL NO DESKTOP / TABLET (MD+) */}
                          <div className="hidden md:block bg-slate-50 rounded-3xl p-5 border border-slate-200 overflow-x-auto">
                            <div className="min-w-[540px]">
                              {/* Cabin Top Identification Header */}
                              <div className="flex items-center justify-between gap-2 text-[11px] font-mono uppercase tracking-wider text-slate-600 mb-3 px-3 py-2 rounded-xl bg-white border border-slate-200/90 shadow-2xs">
                                <span className="inline-flex items-center gap-1.5 font-bold text-slate-800 whitespace-nowrap">
                                  <Bus size={14} className="text-[#C8102E]" />
                                  <span>← Frente (Cabine) · Viação: {activeSegmentObj.companyName || selectedOptionForSeats.company.name}</span>
                                </span>
                                <span className="font-bold text-[#C8102E] bg-red-50 px-2.5 py-0.5 rounded-md border border-red-200/70 whitespace-nowrap">
                                  {activeFloorObj.floorLabel}
                                </span>
                                <span className="text-slate-500 whitespace-nowrap">Fundo do Veículo →</span>
                              </div>

                              {/* Render rows across y = 0..maxY and x = 0..maxX */}
                              <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-2xs space-y-2 relative">
                                {Array.from({ length: activeFloorObj.maxY + 1 }).map((_, rowY) => (
                                  <div
                                    key={rowY}
                                    className="grid gap-1.5 items-center"
                                    style={{
                                      gridTemplateColumns: `repeat(${activeFloorObj.maxX + 1}, minmax(36px, 1fr))`,
                                    }}
                                  >
                                    {Array.from({ length: activeFloorObj.maxX + 1 }).map((__, colX) => {
                                      const cell = activeFloorObj.cells.find(
                                        (c) => c.position.x === colX && c.position.y === rowY
                                      );
                                      return renderSeatCell(cell, colX, rowY, false);
                                    })}
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                        </>
                      )
                    )}
                  </div>

                  {/* Right 5 Cols: Passenger Form + Optional Insurance + Checkout Trigger */}
                  <div className="lg:col-span-5 bg-slate-50/90 rounded-2xl p-4 sm:p-5 border border-slate-200 space-y-4 sm:space-y-5">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
                      <div>
                        <div className="text-[11px] font-mono uppercase tracking-wider text-[#C8102E] font-bold">
                          Etapa 1 · Passageiro &amp; Poltrona
                        </div>
                        <h4 className="text-sm sm:text-base font-bold text-slate-900">
                          {passengersCount} {passengersCount === 1 ? 'Passageiro' : 'Passageiros'}
                          {returnDate && stagedOutboundLeg ? ' · Ida + Volta' : ''}
                        </h4>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-mono text-xs font-bold text-slate-800 bg-white px-2.5 py-1 rounded-lg border border-slate-200 inline-block">
                          Passagem: {formatBRL(totalSelectedSeatsValue)}
                        </span>
                        {selectedInsuranceTotal > 0 && (
                          <div className="text-[10px] font-mono text-emerald-700 font-semibold mt-0.5">
                            + {formatBRL(selectedInsuranceTotal)} seguro opcional
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Resumo Evidente da Viação no Painel Lateral de Confirmação */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200/90 flex items-center justify-between gap-2 shadow-2xs">
                      <div className="flex items-center gap-2.5">
                        <span className="w-8 h-8 rounded-lg bg-red-50 border border-[#C8102E]/20 text-[#C8102E] flex items-center justify-center shrink-0">
                          <Bus size={16} />
                        </span>
                        <div>
                          <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 font-semibold leading-none">
                            Empresa Operadora Confirmada
                          </div>
                          <div className="text-xs sm:text-sm font-extrabold text-slate-900 mt-0.5">
                            Viação:{' '}
                            <span className="text-[#C8102E]">
                              {activeSegmentObj.companyName || selectedOptionForSeats.company.name}
                            </span>
                          </div>
                        </div>
                      </div>
                      <span className="text-[11px] font-mono font-bold px-2 py-1 rounded-md bg-slate-100 text-slate-700">
                        {selectedOptionForSeats.seatClass}
                      </span>
                    </div>

                    {/* Selected Seats Pills */}
                    {selectedSeats.length === 0 ? (
                      <div className="p-4 rounded-xl bg-white border border-dashed border-slate-300 text-xs text-slate-600 text-center space-y-1">
                        <div className="font-bold text-slate-800">
                          Clique nas poltronas verdes (livres) ao lado para selecionar ({selectedSeats.length}/
                          {totalRequiredSelections})
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Ônibus operado por{' '}
                          <strong className="text-[#C8102E]">
                            Viação: {activeSegmentObj.companyName || selectedOptionForSeats.company.name}
                          </strong>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {selectedSeats.map((s) => {
                          const segCompany =
                            seatMapData.segments.find((seg) => seg.segmentIndex === s.segmentIndex)
                              ?.companyName || selectedOptionForSeats.company.name;
                          return (
                            <div
                              key={`${s.segmentIndex}-${s.seatNumber}`}
                              className="px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2 text-xs shadow-2xs"
                            >
                              <div className="space-y-0.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold text-slate-900">
                                    Passageiro {s.passengerNumber}
                                  </span>
                                  <span className="text-slate-300">·</span>
                                  <span className="font-mono text-white bg-[#C8102E] px-2 py-0.5 rounded-md font-bold">
                                    Poltrona {s.seatNumber}
                                  </span>
                                  {seatMapData.segments.length > 1 && (
                                    <span className="text-[10px] font-mono text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                                      {s.segmentIndex === 1 ? '1º Trecho' : '2º Trecho'}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1 text-[11px] text-slate-600 font-semibold">
                                  <Bus size={12} className="text-[#C8102E] shrink-0" />
                                  <span>Viação: {segCompany}</span>
                                </div>
                              </div>
                              <span className="font-mono tabular-nums font-bold text-slate-900 shrink-0">
                                {formatBRL(s.totalPrice)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Se o usuário preencheu Data de Volta e ainda está na Ida, botão para salvar Ida e escolher a Volta */}
                    {returnDate && activeTripStep === 'outbound' && (
                      <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5">
                        <div className="text-xs text-amber-950 font-medium">
                          Você selecionou uma <strong>Data de Volta ({formatDateShort(returnDate)})</strong>. Salve as poltronas da ida para escolher a viagem de volta:
                        </div>
                        <button
                          type="button"
                          disabled={!isAllSeatsSelected}
                          onClick={handleStageOutboundAndGoToInbound}
                          className="w-full py-2.5 px-4 rounded-xl bg-[#DB8902] hover:bg-amber-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
                        >
                          Salvar Poltronas da Ida e Escolher a Volta →
                        </button>
                      </div>
                    )}

                    {/* Dados dos Passageiros + Oferta Opcional Agradável de Seguro */}
                    <div className="space-y-3">
                      {Array.from({ length: passengersCount }).map((_, idx) => {
                        const pForm = passengersForm[idx] || createEmptyPassenger();
                        const insPrice = selectedOptionForSeats.insurancePrice;
                        return (
                          <div
                            key={idx}
                            className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-3 text-xs shadow-2xs"
                          >
                            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                              <span className="font-bold text-slate-900">
                                {passengersCount > 1 ? `Dados do Passageiro ${idx + 1}` : 'Dados do Passageiro'}
                              </span>
                              <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                                Documento com foto no embarque
                              </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[10px] font-mono text-slate-500">Nome Completo</label>
                                <input
                                  type="text"
                                  placeholder="Nome conforme documento"
                                  value={pForm.name}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setPassengersForm((prev) =>
                                      prev.map((item, i) => (i === idx ? { ...item, name: val } : item))
                                    );
                                  }}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-mono text-slate-500">Documento (RG)</label>
                                <input
                                  type="text"
                                  placeholder="Número do RG"
                                  value={pForm.travelDocument}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setPassengersForm((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, travelDocument: val } : item
                                      )
                                    );
                                  }}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-mono text-slate-500">CPF</label>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  maxLength={14}
                                  placeholder="000.000.000-00"
                                  value={pForm.cpf}
                                  onChange={(e) => {
                                    const val = formatCpfMask(e.target.value);
                                    setPassengersForm((prev) =>
                                      prev.map((item, i) => (i === idx ? { ...item, cpf: val } : item))
                                    );
                                  }}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-mono text-slate-500">Data de Nascimento</label>
                                <input
                                  type="date"
                                  value={pForm.birthDate}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setPassengersForm((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, birthDate: val } : item
                                      )
                                    );
                                  }}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono"
                                />
                              </div>
                            </div>

                            {/* Oferta Opcional Convidativa de Seguro Viagem */}
                            <div
                              className={`rounded-xl border p-3 transition-colors ${
                                pForm.includeInsurance
                                  ? 'bg-emerald-50/80 border-emerald-300'
                                  : 'bg-slate-50/80 border-slate-200 hover:border-emerald-300/70'
                              }`}
                            >
                              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={pForm.includeInsurance}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setPassengersForm((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, includeInsurance: checked } : item
                                      )
                                    );
                                    setCreatedBooking(null);
                                  }}
                                  className="mt-0.5 rounded text-emerald-600 focus:ring-emerald-500"
                                />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <span className="inline-flex items-center gap-1.5 font-bold text-slate-900 text-xs">
                                      <Shield size={13} className="text-emerald-600 shrink-0" />
                                      <span>Proteja sua viagem</span>
                                    </span>
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-100/90 text-emerald-900 font-mono text-[11px] font-bold">
                                      {insPrice > 0
                                        ? `por apenas + ${formatBRL(insPrice)}`
                                        : 'Seguro opcional'}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-slate-600 mt-1 leading-snug">
                                    Seguro viagem opcional para tranquilidade contra imprevistos durante o trajeto.
                                  </p>
                                </div>
                              </label>

                              {pForm.includeInsurance && (
                                <div className="mt-2.5 pt-2.5 border-t border-emerald-200/80">
                                  <label className="block text-[10px] font-mono text-emerald-800 font-bold mb-1">
                                    CEP para emissão da Apólice de Seguro
                                  </label>
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    maxLength={9}
                                    placeholder="00000-000"
                                    value={pForm.cep}
                                    onChange={(e) => {
                                      const val = formatCepMask(e.target.value);
                                      setPassengersForm((prev) =>
                                        prev.map((item, i) => (i === idx ? { ...item, cep: val } : item))
                                      );
                                    }}
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white text-xs font-mono"
                                  />
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* PASSO 1: BOTÃO CONTINUAR PARA CHECKOUT */}
                    <div className="space-y-2 pt-2 border-t border-slate-200">
                      {seatMapData.segments.length > 1 && !isAllSeatsSelected && (
                        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-2">
                          <div className="font-semibold">
                            Atenção (Viagem com Conexão): selecione {passengersCount}{' '}
                            {passengersCount === 1 ? 'poltrona' : 'poltronas'} no <strong>1º Trecho</strong> e{' '}
                            {passengersCount} no <strong>2º Trecho</strong> ({selectedSeats.length}/
                            {totalRequiredSelections} selecionadas).
                          </div>
                          {activeSegmentTab === 1 &&
                            selectedSeats.filter((s) => s.segmentIndex === 1).length >= passengersCount && (
                              <button
                                type="button"
                                onClick={() => {
                                  const seg2Obj = seatMapData.segments.find((s) => s.segmentIndex === 2);
                                  setActiveSegmentTab(2);
                                  if (seg2Obj && seg2Obj.floors.length > 0) {
                                    setActiveFloorTab(seg2Obj.floors[0].floorIndex);
                                  }
                                }}
                                className="w-full py-2 px-3 rounded-lg bg-[#DB8902] text-white font-bold uppercase tracking-wider text-[11px] cursor-pointer"
                              >
                                Escolher Poltrona do 2º Trecho da Conexão →
                              </button>
                            )}
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={!isAllSeatsSelected || bookingLoading}
                        onClick={handleExecuteBooking}
                        className="w-full py-3.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer disabled:cursor-not-allowed shadow-sm"
                      >
                        {bookingLoading ? (
                          <>
                            <RefreshCw size={15} className="animate-spin" />
                            <span>Reservando poltronas e abrindo checkout...</span>
                          </>
                        ) : (
                          <>
                            <span>Continuar para o Checkout</span>
                            <ArrowRight size={15} />
                          </>
                        )}
                      </button>

                      {bookingError && (
                        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                          <strong>Não foi possível reservar:</strong> {bookingError}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                  ) : (
                    /* ETAPA 2: TELA DEDICADA DE CHECKOUT SEGURO */
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start animate-in fade-in duration-200">
                      {/* Coluna Esquerda (5 cols): Resumo da Viagem, Valores Separados & Credibilidade */}
                      <div className="lg:col-span-5 space-y-4">
                        <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
                          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
                            <div>
                              <div className="text-[11px] font-mono uppercase tracking-wider text-[#C8102E] font-bold">
                                Resumo da Reserva
                              </div>
                              <h4 className="text-sm sm:text-base font-bold text-slate-900">
                                {selectedOptionForSeats.from.name} → {selectedOptionForSeats.to.name}
                              </h4>
                            </div>
                            <span className="text-[11px] font-mono font-bold px-2.5 py-1 rounded-md bg-white border border-slate-200 text-slate-700 shrink-0">
                              {selectedOptionForSeats.seatClass}
                            </span>
                          </div>

                          <div className="p-3 rounded-xl bg-white border border-slate-200/90 space-y-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                                <Bus size={14} className="text-[#C8102E]" />
                                <span>{selectedOptionForSeats.company.name}</span>
                              </span>
                              <span className="font-mono text-slate-600">
                                {formatDateShort(selectedOptionForSeats.departure.date)} ·{' '}
                                {selectedOptionForSeats.departure.time.slice(0, 5)}
                              </span>
                            </div>

                            {selectedOptionForSeats.withBPE !== undefined && (
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <span className="text-slate-500">Forma de embarque</span>
                                <span
                                  className={`inline-flex items-center gap-1 font-mono font-bold px-2 py-0.5 rounded border ${
                                    selectedOptionForSeats.withBPE
                                      ? 'bg-sky-50 text-sky-800 border-sky-200'
                                      : 'bg-slate-50 text-slate-700 border-slate-200'
                                  }`}
                                >
                                  <Ticket size={11} />
                                  <span>
                                    {selectedOptionForSeats.withBPE
                                      ? 'Embarque direto (BPE)'
                                      : 'Retirada no guichê'}
                                  </span>
                                </span>
                              </div>
                            )}

                            {stagedOutboundLeg && (
                              <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 font-medium">
                                Inclui viagem de ida ({stagedOutboundLeg.option.from.name} →{' '}
                                {stagedOutboundLeg.option.to.name}) + volta selecionada.
                              </div>
                            )}

                            <div className="pt-2 border-t border-slate-100 space-y-1.5">
                              {selectedSeats.map((s) => (
                                <div
                                  key={`summary-${s.segmentIndex}-${s.seatNumber}`}
                                  className="flex items-center justify-between text-xs"
                                >
                                  <span className="text-slate-700">
                                    Passageiro {s.passengerNumber} ·{' '}
                                    <strong className="text-[#C8102E]">Poltrona {s.seatNumber}</strong>
                                    {seatMapData.segments.length > 1
                                      ? ` (${s.segmentIndex === 1 ? '1º Trecho' : '2º Trecho'})`
                                      : ''}
                                  </span>
                                  <span className="font-mono font-semibold text-slate-900">
                                    {formatBRL(s.totalPrice)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>

                          {/* Passageiros Vinculados */}
                          <div className="p-3 rounded-xl bg-white border border-slate-200/90 space-y-1.5 text-xs">
                            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 font-bold">
                              Passageiros na Reserva
                            </div>
                            {Array.from({ length: passengersCount }).map((_, idx) => {
                              const pForm = passengersForm[idx] || createEmptyPassenger();
                              return (
                                <div
                                  key={`pax-sum-${idx}`}
                                  className="flex items-center justify-between gap-2 text-slate-800"
                                >
                                  <span className="font-semibold truncate">
                                    {pForm.name || `Passageiro ${idx + 1}`}
                                  </span>
                                  <span className="font-mono text-[11px] text-slate-500 shrink-0">
                                    {pForm.cpf || 'CPF não informado'}
                                  </span>
                                </div>
                              );
                            })}
                          </div>

                          {/* Valores Separados com Transparência */}
                          <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2 text-xs">
                            <div className="flex items-center justify-between text-slate-700">
                              <span>Passagens e taxas rodoviárias</span>
                              <span className="font-mono font-semibold text-slate-900">
                                {formatBRL(totalSelectedSeatsValue)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="text-slate-700">Seguro viagem opcional</span>
                              {selectedInsuranceTotal > 0 ? (
                                <span className="font-mono font-semibold text-emerald-700">
                                  + {formatBRL(selectedInsuranceTotal)}
                                </span>
                              ) : (
                                <span className="text-[11px] font-mono text-slate-400">
                                  Não contratado
                                </span>
                              )}
                            </div>
                            <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                              <span className="font-bold text-slate-900 text-sm">Total a pagar</span>
                              <span className="font-mono font-extrabold text-base text-[#C8102E]">
                                {formatBRL(totalDisplayedValue)}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Bloco de Credibilidade NC Turismo */}
                        <div className="p-4 rounded-2xl bg-white border border-slate-200/90 space-y-3 shadow-2xs">
                          <div className="text-xs font-bold text-slate-900 text-center">
                            Finalize sua compra com segurança
                          </div>
                          <div className="grid grid-cols-3 gap-2 text-center items-start">
                            <div className="flex flex-col items-center gap-1.5">
                              <InstitutionalLogoBadge
                                src="/logo_cadastur.png"
                                alt="Cadastur — Ministério do Turismo"
                                compact
                              />
                              <span className="text-[10px] font-medium text-slate-600 leading-tight">
                                Agência cadastrada
                              </span>
                            </div>
                            <div className="flex flex-col items-center gap-1.5">
                              <span className="w-9 h-8 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
                                <ShieldCheck size={16} />
                              </span>
                              <span className="text-[10px] font-medium text-slate-600 leading-tight">
                                Conexão segura SSL
                              </span>
                            </div>
                            <div className="flex flex-col items-center gap-1.5">
                              <span className="w-9 h-8 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-800">
                                <Headphones size={15} />
                              </span>
                              <span className="text-[10px] font-medium text-slate-600 leading-tight">
                                Suporte humano NC
                              </span>
                            </div>
                          </div>
                          <div className="pt-2.5 border-t border-slate-100 text-center">
                            <div className="text-xs font-bold text-slate-900">
                              NC Turismo — Desde 1989
                            </div>
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              Tecnologia, experiência e atendimento especializado.
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Coluna Direita (7 cols): Timer 10min + Dados do Comprador + Pagamento */}
                      <div className="lg:col-span-7 space-y-4">
                        <div className="p-4 sm:p-6 rounded-2xl bg-white border-2 border-[#C8102E]/25 space-y-4 shadow-sm">
                          {/* Banner de Reserva Temporária + Contador 10 min */}
                          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="text-xs sm:text-sm font-bold text-emerald-800 flex items-center gap-1.5">
                                <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                                <span>Poltronas reservadas · Prossiga com o pagamento</span>
                              </span>

                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-mono text-xs font-bold border shrink-0 ${
                                  bookingSecondsLeft === 0
                                    ? 'bg-red-50 text-red-700 border-red-200'
                                    : bookingSecondsLeft <= 120
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                }`}
                                title="Tempo estimado que a poltrona permanece bloqueada antes do pagamento"
                              >
                                <Clock size={13} />
                                <span>{formatCountdownMmSs(bookingSecondsLeft)}</span>
                              </span>
                            </div>

                            <p
                              className={`text-[11px] leading-snug ${
                                bookingSecondsLeft === 0 ? 'text-red-700 font-semibold' : 'text-slate-600'
                              }`}
                            >
                              {bookingSecondsLeft === 0
                                ? 'Tempo estimado de 10 minutos expirado. Caso o gateway recuse o pagamento, volte ao mapa e refaça a pré-reserva.'
                                : 'A poltrona permanece bloqueada por cerca de 10 minutos aguardando a confirmação do pagamento.'}
                            </p>
                          </div>

                          {/* Cabeçalho Comprador + Atalho */}
                          <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                            <div className="text-xs font-bold text-slate-900">
                              Dados do Comprador &amp; Pagamento
                            </div>
                            {(passengersForm[0]?.name || passengersForm[0]?.cpf) && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (passengersForm[0]?.name) setBuyerName(passengersForm[0].name);
                                  if (passengersForm[0]?.cpf) setBuyerCpf(passengersForm[0].cpf);
                                }}
                                className="text-[11px] font-semibold text-[#C8102E] hover:underline cursor-pointer"
                              >
                                Usar nome e CPF do passageiro
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                            <div>
                              <label className="block text-[10px] font-mono text-slate-500 mb-0.5">
                                E-mail para envio do bilhete
                              </label>
                              <input
                                type="email"
                                placeholder="seu@email.com"
                                value={buyerEmail}
                                onChange={(e) => setBuyerEmail(e.target.value)}
                                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-mono text-slate-500 mb-0.5">
                                Nome do Comprador
                              </label>
                              <input
                                type="text"
                                placeholder="Nome completo"
                                value={buyerName}
                                onChange={(e) => setBuyerName(e.target.value)}
                                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-mono text-slate-500 mb-0.5">
                                CPF do Comprador
                              </label>
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={14}
                                placeholder="000.000.000-00"
                                value={buyerCpf}
                                onChange={(e) => setBuyerCpf(formatCpfMask(e.target.value))}
                                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-mono text-slate-500 mb-0.5">
                                Telefone / WhatsApp
                              </label>
                              <input
                                type="text"
                                inputMode="tel"
                                maxLength={15}
                                placeholder="(00) 00000-0000"
                                value={buyerPhone}
                                onChange={(e) => setBuyerPhone(formatPhoneMask(e.target.value))}
                                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="block text-[10px] font-mono text-slate-500 mb-0.5">
                                Forma de Pagamento
                              </label>
                              <select
                                value={paymentMethod}
                                onChange={(e) =>
                                  setPaymentMethod(e.target.value as 'creditCard' | 'pix')
                                }
                                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-bold bg-white"
                              >
                                <option value="creditCard">Cartão de Crédito (à vista · 1x)</option>
                                <option value="pix">PIX (Pagamento instantâneo)</option>
                              </select>
                            </div>
                          </div>

                          {paymentMethod === 'creditCard' ? (
                            <div className="grid grid-cols-3 gap-2.5 text-xs bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                              <div className="col-span-3 flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200/80 text-[11px] font-mono text-slate-600">
                                <span>Parcelamento:</span>
                                <strong className="text-slate-900">À vista (1x sem parcelamento)</strong>
                              </div>
                              <div className="col-span-3">
                                <label className="block text-[10px] font-mono text-slate-500 mb-0.5">
                                  Número do Cartão
                                </label>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  maxLength={19}
                                  placeholder="0000 0000 0000 0000"
                                  value={cardNumber}
                                  onChange={(e) => setCardNumber(formatCardNumberMask(e.target.value))}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono text-xs bg-white"
                                />
                              </div>
                              <div className="col-span-3">
                                <label className="block text-[10px] font-mono text-slate-500 mb-0.5">
                                  Nome Impresso no Cartão
                                </label>
                                <input
                                  type="text"
                                  placeholder="NOME COMO NO CARTÃO"
                                  value={cardHolder}
                                  onChange={(e) => setCardHolder(e.target.value.toUpperCase())}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white uppercase"
                                />
                              </div>
                              <div className="col-span-2">
                                <label className="block text-[10px] font-mono text-slate-500 mb-0.5">
                                  Validade (MM/AA)
                                </label>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  maxLength={7}
                                  placeholder="10/30"
                                  value={cardExpiresAt}
                                  onChange={(e) => setCardExpiresAt(formatCardExpiryMask(e.target.value))}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono text-xs bg-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-mono text-slate-500 mb-0.5">
                                  CVV
                                </label>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  maxLength={4}
                                  placeholder="000"
                                  value={cardCvv}
                                  onChange={(e) => setCardCvv(onlyDigits(e.target.value).slice(0, 4))}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono text-xs bg-white"
                                />
                              </div>
                            </div>
                          ) : (
                            <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-900">
                              Ao clicar em <strong>Finalizar Compra</strong>, seu código PIX será gerado para confirmação instantânea dentro da janela de reserva.
                            </div>
                          )}

                          <button
                            type="button"
                            disabled={checkoutLoading}
                            onClick={handleExecuteCheckout}
                            className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-[#C8102E] to-[#DB8902] hover:opacity-95 text-white text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer disabled:opacity-50"
                          >
                            {checkoutLoading ? (
                              <>
                                <RefreshCw size={15} className="animate-spin" />
                                <span>Processando pagamento...</span>
                              </>
                            ) : (
                              <>
                                <CreditCard size={15} />
                                <span>Finalizar Compra · {formatBRL(totalDisplayedValue)}</span>
                              </>
                            )}
                          </button>

                          {checkoutError && (
                            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                              <strong>Erro no Pagamento:</strong> {checkoutError}
                            </div>
                          )}
                        </div>

                        {/* RESULTADO DO CHECKOUT */}
                        {completedPurchase && (() => {
                          const pixCopyCode =
                            completedPurchase?.pix?.qrCode ||
                            completedPurchase?.pix?.code ||
                            completedPurchase?.pix?.emv ||
                            completedPurchase?.qrCode ||
                            completedPurchase?.pixCode ||
                            completedPurchase?.payment?.qrCode ||
                            completedPurchase?.payment?.emv ||
                            '';
                          const pixImageUrl =
                            completedPurchase?.pix?.qrCodeImage ||
                            completedPurchase?.qrCodeImage ||
                            '';

                          return (
                            <div className="p-4 sm:p-5 rounded-2xl bg-emerald-50 border-2 border-emerald-300 space-y-3 text-xs text-emerald-950">
                              <div className="flex items-center justify-between flex-wrap gap-2">
                                <span className="font-bold text-sm flex items-center gap-1.5">
                                  <CheckCircle2 size={17} className="text-emerald-600" />
                                  Pedido Registrado! #{completedPurchase.id}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-emerald-700 text-white font-bold uppercase text-[10px]">
                                  {completedPurchase.status === 'paid'
                                    ? 'Confirmado'
                                    : completedPurchase.status === 'in_confirmation_process'
                                      ? 'Em confirmação'
                                      : completedPurchase.status}
                                </span>
                              </div>

                              {pixImageUrl && (
                                <div className="bg-white p-3 rounded-xl border border-emerald-200 flex justify-center">
                                  <img
                                    src={pixImageUrl}
                                    alt="QR Code PIX para pagamento"
                                    className="w-36 h-36 object-contain"
                                  />
                                </div>
                              )}

                              {pixCopyCode && (
                                <div className="bg-white p-3 rounded-xl border border-emerald-200 space-y-2">
                                  <div className="text-[10px] font-mono uppercase text-emerald-800 font-bold">
                                    PIX Copia e Cola
                                  </div>
                                  <div className="font-mono text-[11px] text-slate-700 break-all bg-slate-50 p-2 rounded border border-slate-200 max-h-24 overflow-y-auto">
                                    {String(pixCopyCode)}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard?.writeText(String(pixCopyCode));
                                      setPixCopied(true);
                                      setTimeout(() => setPixCopied(false), 3000);
                                    }}
                                    className="w-full py-2 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[11px] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                                  >
                                    {pixCopied ? <Check size={13} /> : <Copy size={13} />}
                                    <span>{pixCopied ? 'Código PIX copiado!' : 'Copiar código PIX'}</span>
                                  </button>
                                </div>
                              )}

                              <p className="text-xs text-emerald-900">
                                Os detalhes da sua viagem e a emissão do bilhete serão enviados para{' '}
                                <strong>{buyerEmail}</strong>.
                              </p>

                              {!isFinalPurchaseStatus(completedPurchase.status) && (
                                <div className="pt-2 border-t border-emerald-200/80 flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-[11px] text-emerald-800 inline-flex items-center gap-1.5">
                                    <RefreshCw size={12} className="animate-spin text-emerald-600" />
                                    <span>Aguardando confirmação · verificando automaticamente</span>
                                  </span>
                                  <button
                                    type="button"
                                    disabled={checkingPurchaseStatus}
                                    onClick={handleRefreshPurchaseStatus}
                                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-emerald-100 border border-emerald-300 text-emerald-900 font-bold text-[11px] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    <RefreshCw
                                      size={12}
                                      className={checkingPurchaseStatus ? 'animate-spin' : ''}
                                    />
                                    <span>
                                      {checkingPurchaseStatus
                                        ? 'Verificando...'
                                        : 'Já realizei o pagamento'}
                                    </span>
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  )}

                  {/* Atendimento Consultivo NC Turismo */}
                  <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500">
                      Precisa de apoio da equipe NC Turismo?
                    </span>
                    <a
                      href={`https://wa.me/554132811153?text=${encodeURIComponent(
                        `Olá! Consultei no Portal Rodoviário NC Turismo a viagem ${selectedOptionForSeats.from.name} -> ${selectedOptionForSeats.to.name} em ${formatDateShort(
                          selectedOptionForSeats.departure.date
                        )} às ${selectedOptionForSeats.departure.time.slice(0, 5)} (${
                          selectedOptionForSeats.company.name
                        }).`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 hover:underline"
                    >
                      <MessageSquare size={13} />
                      <span>Atendimento WhatsApp</span>
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
