import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://wobyttuvrgrzjyakvhkk.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_XM7hPwvPrridh6zqFORX0g_pq0CM6U7';
const STORAGE_BUCKET = 'deposit-proofs';
const FALLBACK_PROOF_BUCKET = 'Exchange-proofs';
const KYC_BUCKET = 'kyc-documents';
const DEPOSIT_ADDRESS = '0xD54f0CA87eCf1bd87aF4A26551dd88fB1c130f7D';
const ADMIN_EMAIL = 'wellwisher1413@gmail.com';
const EMAIL_FUNCTION_NAME = 'send-p2p-notification';
const APK_DOWNLOAD_HREF =
  'https://github.com/maalikbest786-oss/OTC-PLATFORM-P2P/releases/download/v1.0.0/otc-trading.apk';
const APK_DOWNLOAD_FILENAME = 'OTC-Trading.apk';

const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
const MAX_DISPUTES_BEFORE_SUSPEND = 3;

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

const INITIAL_PAIRS = [
  'SIDRA/USDT',
  'RUBI/USDT',
  'TIKCOIN/USDT',
  'ITL/USDT',
  'ITLG/USDT',
  'VERY/USDT',
];
const DEFAULT_FEE_TYPE = 'PERCENTAGE';
const DEFAULT_FEE_VALUE = 1.0;
const DEFAULT_FEE_MODE = 'SPLIT_50_50';
const DEFAULT_WITHDRAW_FEE_USDT = 0.1;
const DEFAULT_SUPPORT_LINK = 'https://t.me/';
const DEFAULT_SUPPORT_LABEL = 'Customer Service (Telegram / WhatsApp / Discord)';

function normalizePair(pairVal) {
  return String(pairVal || '').trim().toUpperCase();
}

function generateUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function getOrderQty(ord) {
  return Number(ord?.coin_quantity ?? ord?.coin_amount ?? 0) || 0;
}

function getOrderPrice(ord) {
  return Number(ord?.price_per_coin ?? ord?.price ?? 0) || 0;
}

function getDepositAmount(dep) {
  return Number(dep?.amount_usdt ?? dep?.amount ?? 0) || 0;
}

function getTradeDeadlineMs(tr) {
  const isSent =
    Boolean(tr?.seller_sent) ||
    String(tr?.status || '').toUpperCase() === 'SENT_AWAITING_BUYER' ||
    String(tr?.status || '').toUpperCase() === 'TRANSFERRED';
  const baseIso = isSent
    ? tr?.seller_sent_at || tr?.updated_at || tr?.created_at
    : tr?.created_at || tr?.updated_at;
  const parsed = baseIso ? Date.parse(baseIso) : Date.now();
  const safeBase = Number.isNaN(parsed) ? Date.now() : parsed;
  return safeBase + TWO_HOURS_MS;
}

function formatRemainingTime(remainingMs) {
  if (remainingMs <= 0) return '00:00:00';
  const totalSec = Math.floor(remainingMs / 1000);
  const hrs = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const secs = String(totalSec % 60).padStart(2, '0');
  return `${hrs}:${mins}:${secs}`;
}

function parseTimestampMs(rawDate) {
  if (!rawDate) return 0;
  const parsed = Date.parse(rawDate);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function computeTotalTradeFeeUsdt(tradeUsdtAmount, feeType, feeValue) {
  const safeAmt = Math.max(0, Number(tradeUsdtAmount) || 0);
  const safeRate = Math.max(0, Number(feeValue) || 0);
  const typeUpper = String(feeType || DEFAULT_FEE_TYPE).toUpperCase();

  if (typeUpper === 'PERCENTAGE') {
    return Number(((safeAmt * safeRate) / 100).toFixed(4));
  }
  return Number(safeRate.toFixed(4));
}

function computeSideFees(totalFeeUsdt, feeMode) {
  const safeFee = Math.max(0, Number(totalFeeUsdt) || 0);
  const mode = String(feeMode || DEFAULT_FEE_MODE).toUpperCase();
  if (mode === 'BUYER_ALL') {
    return { buyerFee: safeFee, sellerFee: 0, mode: 'BUYER_ALL' };
  }
  if (mode === 'SELLER_ALL') {
    return { buyerFee: 0, sellerFee: safeFee, mode: 'SELLER_ALL' };
  }
  return {
    buyerFee: Number((safeFee * 0.5).toFixed(4)),
    sellerFee: Number((safeFee * 0.5).toFixed(4)),
    mode: 'SPLIT_50_50',
  };
}

function sanitizePayloadForTable(tableName, obj) {
  const clean = { ...obj };
  if (tableName === 'app_users') {
    delete clean.user_id;
  }
  return clean;
}

function guessFallbackValueForColumn(colName, payload) {
  const lower = String(colName || '').toLowerCase();
  if (lower.includes('date') || lower.includes('_at') || lower.includes('time')) {
    return new Date().toISOString();
  }
  if (
    lower.includes('amount') ||
    lower.includes('balance') ||
    lower.includes('price') ||
    lower.includes('qty') ||
    lower.includes('quantity') ||
    lower.includes('fee') ||
    lower.includes('count')
  ) {
    return payload.amount ?? payload.available_balance ?? payload.balance ?? 0;
  }
  if (lower.includes('email')) {
    return payload.user_email || payload.email || 'user@example.com';
  }
  if (lower.includes('name')) {
    return (
      payload.name ||
      payload.user_name ||
      (payload.email ? String(payload.email).split('@')[0] : 'User')
    );
  }
  if (lower.includes('role')) {
    return payload.role || 'user';
  }
  if (lower.includes('hash') || lower.includes('ref') || lower.includes('tx')) {
    return payload.tx_reference || '';
  }
  if (lower.includes('wallet') || lower.includes('address')) {
    return payload.bep20_address || payload.wallet_address || DEPOSIT_ADDRESS;
  }
  if (
    lower.includes('proof') ||
    lower.includes('url') ||
    lower.includes('receipt') ||
    lower.includes('avatar')
  ) {
    return payload.avatar_url || payload.proof_url || '';
  }
  if (lower.includes('status')) {
    return payload.status || 'PENDING';
  }
  return 'User';
}

function extractMissingSchemaColumn(errMsg, tableName) {
  const msg = String(errMsg || '');
  const notNullMatch = msg.match(
    new RegExp(`null value in column "([^"]+)" of relation "${tableName}"`, 'i')
  );
  if (notNullMatch?.[1]) {
    return { type: 'NOT_NULL', column: notNullMatch[1] };
  }

  const schemaCacheMatch = msg.match(
    new RegExp(`Could not find the '([^']+)' column of '${tableName}'`, 'i')
  );
  if (schemaCacheMatch?.[1]) {
    return { type: 'MISSING_COL', column: schemaCacheMatch[1] };
  }

  return null;
}

async function insertWithFallback(tableName, basePayload) {
  const payload = sanitizePayloadForTable(tableName, basePayload);
  const triedColumns = new Set();

  for (let attempt = 0; attempt < 25; attempt += 1) {
    const safePayload = sanitizePayloadForTable(tableName, payload);
    const { data, error } = await supabase
      .from(tableName)
      .insert([safePayload])
      .select()
      .maybeSingle();

    if (!error) return data;

    const info = extractMissingSchemaColumn(error.message, tableName);
    if (!info || !info.column || triedColumns.has(`${info.type}:${info.column}`)) {
      throw error;
    }

    triedColumns.add(`${info.type}:${info.column}`);
    if (info.type === 'MISSING_COL') {
      delete payload[info.column];
    } else {
      payload[info.column] = guessFallbackValueForColumn(info.column, payload);
    }
  }
}

async function updateWithFallback(tableName, matchCol, matchVal, baseUpdates) {
  const updates = sanitizePayloadForTable(tableName, baseUpdates);
  const triedColumns = new Set();

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const safeUpdates = sanitizePayloadForTable(tableName, updates);
    const { data, error } = await supabase
      .from(tableName)
      .update(safeUpdates)
      .eq(matchCol, matchVal)
      .select()
      .maybeSingle();

    if (!error) return data;

    const info = extractMissingSchemaColumn(error.message, tableName);
    if (!info || !info.column || triedColumns.has(`${info.type}:${info.column}`)) {
      throw error;
    }

    triedColumns.add(`${info.type}:${info.column}`);
    if (info.type === 'MISSING_COL') {
      delete updates[info.column];
    } else {
      updates[info.column] = guessFallbackValueForColumn(info.column, updates);
    }
  }
}

async function fetchUserBalanceRecord(userId, email) {
  if (userId) {
    const { data: byId } = await supabase
      .from('app_users')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    if (byId) return byId;
  }

  if (email) {
    const { data: byEmail } = await supabase
      .from('app_users')
      .select('*')
      .eq('email', email)
      .maybeSingle();
    if (byEmail) return byEmail;
  }

  return null;
}

async function adjustUserBalance(userId, email, rawName, deltaAmt) {
  const profile = await fetchUserBalanceRecord(userId, email);
  const currentBal =
    Number(
      profile?.available_balance ?? profile?.balance ?? profile?.usdt_balance ?? 0
    ) || 0;
  const updatedBal = Number(Math.max(0, currentBal + deltaAmt).toFixed(4));
  const resolvedName =
    profile?.name ||
    rawName ||
    (email ? String(email).split('@')[0] : 'User');

  if (profile && profile.id) {
    const balancePayload = {};
    if ('available_balance' in profile) balancePayload.available_balance = updatedBal;
    if ('balance' in profile) balancePayload.balance = updatedBal;
    if ('usdt_balance' in profile) balancePayload.usdt_balance = updatedBal;
    if (Object.keys(balancePayload).length === 0) {
      balancePayload.available_balance = updatedBal;
      balancePayload.balance = updatedBal;
      balancePayload.usdt_balance = updatedBal;
    }
    if ('name' in profile && !profile.name) {
      balancePayload.name = resolvedName;
    }
    if ('email' in profile && !profile.email && email) {
      balancePayload.email = email;
    }

    await updateWithFallback('app_users', 'id', profile.id, balancePayload);
  } else if (userId || email) {
    await insertWithFallback('app_users', {
      ...(userId ? { id: userId } : {}),
      name: resolvedName,
      email: email || '',
      available_balance: updatedBal,
      balance: updatedBal,
      usdt_balance: updatedBal,
    });
  }

  return updatedBal;
}

async function sendEmailNotification(toEmail, subject, message) {
  if (!toEmail) return;
  try {
    await supabase.functions.invoke(EMAIL_FUNCTION_NAME, {
      body: {
        to: toEmail,
        subject,
        message,
      },
    });
  } catch {
    // Edge function optional until deployed
  }
}

function hasDisputeRecord(tradeRow) {
  return Boolean(
    String(tradeRow?.status || '').toUpperCase() === 'DISPUTED' ||
      String(tradeRow?.dispute_reason || '').trim() ||
      String(tradeRow?.seller_dispute_response || '').trim() ||
      tradeRow?.dispute_raised_by
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState('order_book');
  const [showSupportBox, setShowSupportBox] = useState(false);

  const [supportLink, setSupportLink] = useState(() => {
    try {
      const saved = localStorage.getItem('px_support_link_v1');
      return saved && saved.trim() ? saved.trim() : DEFAULT_SUPPORT_LINK;
    } catch {
      return DEFAULT_SUPPORT_LINK;
    }
  });
  const [supportLabel, setSupportLabel] = useState(() => {
    try {
      const saved = localStorage.getItem('px_support_label_v1');
      return saved && saved.trim() ? saved.trim() : DEFAULT_SUPPORT_LABEL;
    } catch {
      return DEFAULT_SUPPORT_LABEL;
    }
  });
  const [supportLinkInput, setSupportLinkInput] = useState(() => supportLink);
  const [supportLabelInput, setSupportLabelInput] = useState(() => supportLabel);

  const [warningAdjByUserId, setWarningAdjByUserId] = useState(() => {
    try {
      const saved = localStorage.getItem('px_warning_adj_v1');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const [liftedUserIds, setLiftedUserIds] = useState(() => {
    try {
      const saved = localStorage.getItem('px_lifted_users_v1');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const [rejectionReasonsMap, setRejectionReasonsMap] = useState(() => {
    try {
      const saved = localStorage.getItem('px_rejection_reasons_v1');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const [rejectReasonInputs, setRejectReasonInputs] = useState({});

  const [pairs, setPairs] = useState(() => {
    try {
      const saved = localStorage.getItem('px_pairs_v1');
      const parsed = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : INITIAL_PAIRS;
    } catch {
      return INITIAL_PAIRS;
    }
  });
  const [selectedPair, setSelectedPair] = useState(() => pairs[0] || INITIAL_PAIRS[0]);
  const [orderSide, setOrderSide] = useState('buy');
  const [session, setSession] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const seenTradeEventsRef = useRef(new Set());
  const takeOrderBoxRef = useRef(null);
  const loadSeqRef = useRef(0);
  const selectedPairRef = useRef(selectedPair);
  const pairsRef = useRef(pairs);

  const [feeType, setFeeType] = useState(() => {
    try {
      const saved = localStorage.getItem('px_fee_type_v1');
      const upper = String(saved || DEFAULT_FEE_TYPE).toUpperCase();
      return ['PERCENTAGE', 'FIXED_USDT'].includes(upper) ? upper : DEFAULT_FEE_TYPE;
    } catch {
      return DEFAULT_FEE_TYPE;
    }
  });
  const [feeValue, setFeeValue] = useState(() => {
    try {
      const saved = localStorage.getItem('px_fee_value_v1');
      const val = saved !== null ? parseFloat(saved) : DEFAULT_FEE_VALUE;
      return !Number.isNaN(val) && val >= 0 ? val : DEFAULT_FEE_VALUE;
    } catch {
      return DEFAULT_FEE_VALUE;
    }
  });
  const [feeMode, setFeeMode] = useState(() => {
    try {
      const saved = localStorage.getItem('px_fee_mode_v1');
      const upper = String(saved || DEFAULT_FEE_MODE).toUpperCase();
      return ['SPLIT_50_50', 'BUYER_ALL', 'SELLER_ALL'].includes(upper)
        ? upper
        : DEFAULT_FEE_MODE;
    } catch {
      return DEFAULT_FEE_MODE;
    }
  });
  const [withdrawFeeUsdt, setWithdrawFeeUsdt] = useState(() => {
    try {
      const saved = localStorage.getItem('px_withdraw_fee_v1');
      const val = saved !== null ? parseFloat(saved) : DEFAULT_WITHDRAW_FEE_USDT;
      return !Number.isNaN(val) && val >= 0 ? val : DEFAULT_WITHDRAW_FEE_USDT;
    } catch {
      return DEFAULT_WITHDRAW_FEE_USDT;
    }
  });

  const [newPairInput, setNewPairInput] = useState('');
  const [feeTypeInput, setFeeTypeInput] = useState(() => feeType);
  const [feeValueInput, setFeeValueInput] = useState(() => String(feeValue));
  const [feeModeInput, setFeeModeInput] = useState(() => feeMode);
  const [withdrawFeeInput, setWithdrawFeeInput] = useState(() => String(withdrawFeeUsdt));

  const [authMode, setAuthMode] = useState('password');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authMessage, setAuthMessage] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [showSetPasswordModal, setShowSetPasswordModal] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const [profileRecord, setProfileRecord] = useState(null);
  const [profileNameInput, setProfileNameInput] = useState('');
  const [profileBep20Input, setProfileBep20Input] = useState('');
  const [profileAvatarUrl, setProfileAvatarUrl] = useState('');
  const [avatarFile, setAvatarFile] = useState(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [appealText, setAppealText] = useState('');
  const [submittingAppeal, setSubmittingAppeal] = useState(false);

  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawPassword, setWithdrawPassword] = useState('');
  const [submittingWithdraw, setSubmittingWithdraw] = useState(false);
  const [withdrawalsAdmin, setWithdrawalsAdmin] = useState([]);
  const [userWithdrawals, setUserWithdrawals] = useState([]);

  const [availableBalance, setAvailableBalance] = useState(0);
  const [orders, setOrders] = useState([]);
  const [allPairsOrdersCount, setAllPairsOrdersCount] = useState({});
  const [kycNameByUserId, setKycNameByUserId] = useState({});
  const [userNameById, setUserNameById] = useState({});
  const [rawDisputeCountById, setRawDisputeCountById] = useState({});
  const [userStatsById, setUserStatsById] = useState({});
  const [trades, setTrades] = useState([]);
  const [allTradesAdmin, setAllTradesAdmin] = useState([]);
  const [pendingDeposits, setPendingDeposits] = useState([]);
  const [userDeposits, setUserDeposits] = useState([]);
  const [depositStatusOverrides, setDepositStatusOverrides] = useState({});
  const [usersList, setUsersList] = useState([]);
  const [kycSubmissionsAdmin, setKycSubmissionsAdmin] = useState([]);
  const [loadingData, setLoadingData] = useState(true);
  const [statusBanner, setStatusBanner] = useState(null);
  const [popupAlert, setPopupAlert] = useState(null);

  const [showWithdrawHistory, setShowWithdrawHistory] = useState(false);
  const [showKycHistory, setShowKycHistory] = useState(false);
  const [showDepositHistory, setShowDepositHistory] = useState(false);
  const [showTradeHistory, setShowTradeHistory] = useState(false);
  const [showDisputeHistory, setShowDisputeHistory] = useState(true);

  const [kycRecord, setKycRecord] = useState(null);
  const [showKycPopup, setShowKycPopup] = useState(false);
  const [kycFullName, setKycFullName] = useState('');
  const [kycIdNumber, setKycIdNumber] = useState('');
  const [frontIdFile, setFrontIdFile] = useState(null);
  const [backIdFile, setBackIdFile] = useState(null);
  const [selfieFile, setSelfieFile] = useState(null);
  const [submittingKyc, setSubmittingKyc] = useState(false);

  const [pricePerCoin, setPricePerCoin] = useState('');
  const [coinQuantity, setCoinQuantity] = useState('');
  const [receivingWallet, setReceivingWallet] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [cancellingOrderId, setCancellingOrderId] = useState(null);

  const [selectedOrderToTake, setSelectedOrderToTake] = useState(null);
  const [takeQuantity, setTakeQuantity] = useState('');
  const [takingOrder, setTakingOrder] = useState(false);

  const [tradeHashInputs, setTradeHashInputs] = useState({});
  const [tradeProofFiles, setTradeProofFiles] = useState({});
  const [disputeReasonInputs, setDisputeReasonInputs] = useState({});
  const [sellerDisputeReplyInputs, setSellerDisputeReplyInputs] = useState({});
  const [sellerDisputeHashInputs, setSellerDisputeHashInputs] = useState({});
  const [submittingTradeAction, setSubmittingTradeAction] = useState(null);
  const [autoCompletingIds, setAutoCompletingIds] = useState({});

  const [depositAmount, setDepositAmount] = useState('');
  const [txReference, setTxReference] = useState('');
  const [receiptFile, setReceiptFile] = useState(null);
  const [submittingDeposit, setSubmittingDeposit] = useState(false);

  const [balanceInputs, setBalanceInputs] = useState({});
  const [updatingAdmin, setUpdatingAdmin] = useState(false);

  useEffect(() => {
    selectedPairRef.current = selectedPair;
  }, [selectedPair]);

  useEffect(() => {
    pairsRef.current = pairs;
  }, [pairs]);

  const isAdmin =
    Boolean(session?.user?.email) &&
    session.user.email.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase();

  const kycStatusUpper = String(kycRecord?.status || '').toUpperCase();
  const isKycApproved = isAdmin || kycStatusUpper === 'APPROVED';
  const isKycPending = !isAdmin && kycStatusUpper === 'PENDING';

  function getItemRejectionReason(item, scopeKey) {
    return (
      String(
        item?.rejection_reason ||
          item?.reject_reason ||
          item?.reason ||
          rejectionReasonsMap[scopeKey] ||
          ''
      ).trim() || ''
    );
  }

  const latestRejectedKycReason = useMemo(() => {
    if (!kycRecord || kycStatusUpper !== 'REJECTED') return '';
    return getItemRejectionReason(kycRecord, `kyc_${kycRecord.id}`);
  }, [kycRecord, kycStatusUpper, rejectionReasonsMap]);

  const latestRejectedDeposit = useMemo(() => {
    if (!Array.isArray(userDeposits) || userDeposits.length === 0) return null;
    const newestDeposit = userDeposits[0];
    if (!newestDeposit) return null;
    return String(newestDeposit.status || '').toUpperCase() === 'REJECTED'
      ? newestDeposit
      : null;
  }, [userDeposits]);

  const latestRejectedWithdrawal = useMemo(() => {
    if (!Array.isArray(userWithdrawals) || userWithdrawals.length === 0) return null;
    const newestWithdrawal = userWithdrawals[0];
    if (!newestWithdrawal) return null;
    return String(newestWithdrawal.status || '').toUpperCase() === 'REJECTED'
      ? newestWithdrawal
      : null;
  }, [userWithdrawals]);

  const currentUserStats = useMemo(() => {
    const uid = session?.user?.id;
    if (!uid) {
      return { total: 0, completed: 0, disputes: 0, rate: 100 };
    }
    const base = userStatsById[uid] || {
      total: 0,
      completed: 0,
      disputes: 0,
      rate: 100,
    };
    const rawDisp = rawDisputeCountById[uid] ?? base.disputes;
    const adj = Number(warningAdjByUserId[uid] || 0);
    const effectiveDisputes = Math.max(0, rawDisp + adj);
    return {
      ...base,
      disputes: effectiveDisputes,
    };
  }, [session?.user?.id, userStatsById, rawDisputeCountById, warningAdjByUserId]);

  const isDisputeSuspended = useMemo(() => {
    if (isAdmin) return false;
    const uid = session?.user?.id;
    if (uid && liftedUserIds[uid]) return false;
    const explicitFlag = Boolean(
      profileRecord?.is_suspended || profileRecord?.suspended_by_disputes
    );
    return (
      (explicitFlag && (!uid || !liftedUserIds[uid])) ||
      currentUserStats.disputes >= MAX_DISPUTES_BEFORE_SUSPEND
    );
  }, [isAdmin, session?.user?.id, liftedUserIds, profileRecord, currentUserStats.disputes]);

  const suspendedUntilMs = useMemo(() => {
    const uid = session?.user?.id;
    if (uid && liftedUserIds[uid]) return 0;
    return parseTimestampMs(profileRecord?.suspended_until);
  }, [session?.user?.id, liftedUserIds, profileRecord]);

  const isTradeSuspended = !isAdmin && (suspendedUntilMs > nowMs || isDisputeSuspended);

  const tradeTotal = useMemo(() => {
    const price = parseFloat(pricePerCoin) || 0;
    const qty = parseFloat(coinQuantity) || 0;
    return price * qty;
  }, [pricePerCoin, coinQuantity]);

  const estimatedTotalFeeUsdt = useMemo(() => {
    return computeTotalTradeFeeUsdt(tradeTotal, feeType, feeValue);
  }, [tradeTotal, feeType, feeValue]);

  const sideFees = useMemo(
    () => computeSideFees(estimatedTotalFeeUsdt, feeMode),
    [estimatedTotalFeeUsdt, feeMode]
  );

  const displayedSideFee = useMemo(() => {
    return orderSide === 'buy' ? sideFees.buyerFee : sideFees.sellerFee;
  }, [orderSide, sideFees]);

  const matchedTradeItems = useMemo(
    () => trades.filter((t) => t._recordType === 'MATCHED_TRADE'),
    [trades]
  );
  const orderListingItems = useMemo(
    () => trades.filter((t) => t._recordType === 'ORDER_LISTING'),
    [trades]
  );

  const activeMatchedTrades = useMemo(() => {
    return matchedTradeItems.filter((tr) => {
      const stUpper = String(tr.status || 'AWAITING_TRANSFER_FROM_SELLER').toUpperCase();
      return (
        stUpper !== 'COMPLETED' &&
        stUpper !== 'AUTO_COMPLETED' &&
        stUpper !== 'CANCELLED' &&
        !Boolean(tr.buyer_confirmed)
      );
    });
  }, [matchedTradeItems]);

  const hasActiveTrade = activeMatchedTrades.length > 0;

  const escrowHoldUsdt = useMemo(() => {
    if (!session?.user?.id) return 0;
    let hold = 0;
    activeMatchedTrades.forEach((tr) => {
      const amt = Number(tr.total_usdt || 0) || 0;
      const tFee =
        typeof tr.fee_usdt === 'number'
          ? tr.fee_usdt
          : computeTotalTradeFeeUsdt(amt, feeType, feeValue);
      const tMode = tr.fee_mode || feeMode;
      const { buyerFee, sellerFee } = computeSideFees(tFee, tMode);
      if (tr.buyer_id === session.user.id) {
        hold += amt + buyerFee;
      }
      if (tr.seller_id === session.user.id && sellerFee > 0) {
        hold += sellerFee;
      }
    });
    return Number(hold.toFixed(4));
  }, [activeMatchedTrades, session?.user?.id, feeType, feeValue, feeMode]);

  const displayAvailableBalance = useMemo(() => {
    if (isAdmin) return availableBalance;
    return Number(Math.max(0, availableBalance - escrowHoldUsdt).toFixed(2));
  }, [isAdmin, availableBalance, escrowHoldUsdt]);

  const takeOrderTotalUsdt = useMemo(() => {
    if (!selectedOrderToTake) return 0;
    const qty = parseFloat(takeQuantity) || 0;
    return qty * getOrderPrice(selectedOrderToTake);
  }, [selectedOrderToTake, takeQuantity]);

  const parsedWithdrawAmount = parseFloat(withdrawAmount) || 0;
  const totalWithdrawDeduction = Number(
    (parsedWithdrawAmount + withdrawFeeUsdt).toFixed(4)
  );

  const pendingWithdrawalsList = useMemo(
    () =>
      withdrawalsAdmin.filter(
        (w) => String(w.status || 'PENDING').toUpperCase() === 'PENDING'
      ),
    [withdrawalsAdmin]
  );
  const closedWithdrawalsList = useMemo(
    () =>
      withdrawalsAdmin.filter(
        (w) => String(w.status || 'PENDING').toUpperCase() !== 'PENDING'
      ),
    [withdrawalsAdmin]
  );

  const pendingKycList = useMemo(
    () =>
      kycSubmissionsAdmin.filter(
        (k) => String(k.status || 'PENDING').toUpperCase() === 'PENDING'
      ),
    [kycSubmissionsAdmin]
  );
  const closedKycList = useMemo(
    () =>
      kycSubmissionsAdmin.filter(
        (k) => String(k.status || 'PENDING').toUpperCase() !== 'PENDING'
      ),
    [kycSubmissionsAdmin]
  );

  const pendingDepositsList = useMemo(
    () =>
      pendingDeposits.filter((d) => {
        const st = String(
          depositStatusOverrides[d.id] || d.status || 'PENDING'
        ).toUpperCase();
        return st === 'PENDING';
      }),
    [pendingDeposits, depositStatusOverrides]
  );
  const closedDepositsList = useMemo(
    () =>
      pendingDeposits.filter((d) => {
        const st = String(
          depositStatusOverrides[d.id] || d.status || 'PENDING'
        ).toUpperCase();
        return st !== 'PENDING';
      }),
    [pendingDeposits, depositStatusOverrides]
  );

  const currentDisputesList = useMemo(
    () =>
      allTradesAdmin.filter((t) => {
        const st = String(t.status || '').toUpperCase();
        return st === 'DISPUTED';
      }),
    [allTradesAdmin]
  );

  const resolvedDisputesHistoryList = useMemo(
    () =>
      allTradesAdmin.filter((t) => {
        const st = String(t.status || '').toUpperCase();
        const isResolved =
          st === 'COMPLETED' || st === 'AUTO_COMPLETED' || st === 'CANCELLED';
        return isResolved && hasDisputeRecord(t);
      }),
    [allTradesAdmin]
  );

  const activeAdminTradesList = useMemo(
    () =>
      allTradesAdmin.filter((t) => {
        const st = String(t.status || '').toUpperCase();
        return (
          st !== 'COMPLETED' &&
          st !== 'AUTO_COMPLETED' &&
          st !== 'CANCELLED' &&
          st !== 'DISPUTED'
        );
      }),
    [allTradesAdmin]
  );

  const closedAdminTradesList = useMemo(
    () =>
      allTradesAdmin.filter((t) => {
        const st = String(t.status || '').toUpperCase();
        const isResolved =
          st === 'COMPLETED' || st === 'AUTO_COMPLETED' || st === 'CANCELLED';
        return isResolved && !hasDisputeRecord(t);
      }),
    [allTradesAdmin]
  );

  const moderationUsersList = useMemo(() => {
    const mapById = new Map();

    usersList.forEach((u) => {
      if (u?.id) {
        mapById.set(u.id, u);
      }
    });

    Object.keys(rawDisputeCountById).forEach((uid) => {
      if (!mapById.has(uid)) {
        mapById.set(uid, {
          id: uid,
          name: kycNameByUserId[uid] || userNameById[uid] || uid,
          email: '',
        });
      }
    });

    currentDisputesList.forEach((d) => {
      [d.seller_id, d.buyer_id].forEach((uid) => {
        if (uid && !mapById.has(uid)) {
          mapById.set(uid, {
            id: uid,
            name: kycNameByUserId[uid] || userNameById[uid] || uid,
            email:
              uid === d.seller_id ? d.seller_email || '' : d.buyer_email || '',
          });
        }
      });
    });

    return Array.from(mapById.values()).filter((u) => {
      const uid = u.id;
      const rawDisp = rawDisputeCountById[uid] || 0;
      const adj = Number(warningAdjByUserId[uid] || 0);
      const effDisp = Math.max(0, rawDisp + adj);
      const hasActiveTimedSuspension =
        !liftedUserIds[uid] && parseTimestampMs(u.suspended_until) > nowMs;
      return (
        Boolean(u.last_appeal_message) ||
        Boolean(u.is_suspended && !liftedUserIds[uid]) ||
        Boolean(u.suspended_by_disputes && !liftedUserIds[uid]) ||
        hasActiveTimedSuspension ||
        effDisp > 0 ||
        rawDisp > 0 ||
        adj !== 0
      );
    });
  }, [
    usersList,
    rawDisputeCountById,
    kycNameByUserId,
    userNameById,
    currentDisputesList,
    warningAdjByUserId,
    liftedUserIds,
    nowMs,
  ]);

  useEffect(() => {
    try {
      localStorage.setItem('px_support_link_v1', supportLink);
      localStorage.setItem('px_support_label_v1', supportLabel);
    } catch {}
    setSupportLinkInput(supportLink);
    setSupportLabelInput(supportLabel);
  }, [supportLink, supportLabel]);

  useEffect(() => {
    try {
      localStorage.setItem('px_warning_adj_v1', JSON.stringify(warningAdjByUserId));
    } catch {}
  }, [warningAdjByUserId]);

  useEffect(() => {
    try {
      localStorage.setItem('px_lifted_users_v1', JSON.stringify(liftedUserIds));
    } catch {}
  }, [liftedUserIds]);

  useEffect(() => {
    try {
      localStorage.setItem(
        'px_rejection_reasons_v1',
        JSON.stringify(rejectionReasonsMap)
      );
    } catch {}
  }, [rejectionReasonsMap]);

  useEffect(() => {
    if (selectedOrderToTake && takeOrderBoxRef.current) {
      takeOrderBoxRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [selectedOrderToTake]);

  useEffect(() => {
    try {
      localStorage.setItem('px_pairs_v1', JSON.stringify(pairs));
    } catch {}
    if (pairs.length > 0 && !pairs.includes(selectedPair)) {
      setSelectedPair(pairs[0]);
    }
  }, [pairs, selectedPair]);

  useEffect(() => {
    try {
      localStorage.setItem('px_fee_type_v1', feeType);
      localStorage.setItem('px_fee_value_v1', String(feeValue));
      localStorage.setItem('px_fee_mode_v1', feeMode);
      localStorage.setItem('px_withdraw_fee_v1', String(withdrawFeeUsdt));
    } catch {}
    setFeeTypeInput(feeType);
    setFeeValueInput(String(feeValue));
    setFeeModeInput(feeMode);
    setWithdrawFeeInput(String(withdrawFeeUsdt));
  }, [feeType, feeValue, feeMode, withdrawFeeUsdt]);

  useEffect(() => {
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(({ data }) => {
      if (mounted) {
        const nextSess = data.session ?? null;
        setSession(nextSess);
        if (nextSess?.user) {
          checkPasswordSetupNeeded(nextSess.user);
        }
      }
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (mounted) {
        setSession(nextSession ?? null);
        if (event === 'PASSWORD_RECOVERY' && nextSession?.user) {
          setShowSetPasswordModal(true);
        } else if (nextSession?.user) {
          checkPasswordSetupNeeded(nextSession.user);
        } else {
          setShowSetPasswordModal(false);
        }
      }
    });

    return () => {
      mounted = false;
      authListener?.subscription?.unsubscribe();
    };
  }, []);

  function checkPasswordSetupNeeded(user) {
    const hasSetPassword = Boolean(user?.user_metadata?.password_set);
    if (!hasSetPassword) {
      setShowSetPasswordModal(true);
    } else {
      setShowSetPasswordModal(false);
    }
  }

  useEffect(() => {
    loadExchangeData({ notifyOnChange: false });
  }, [session?.user?.id, session?.user?.email, selectedPair, pairs]);

  useEffect(() => {
    if (!session?.user?.id) return;

    const channel = supabase
      .channel(`user_alerts_${session.user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'trades' },
        (payload) => {
          const row = payload.new || {};
          if (row.seller_id === session.user.id || row.buyer_id === session.user.id) {
            showLiveTradeAlert(row, session.user.id);
            loadExchangeData({ notifyOnChange: true });
          }
        }
      )
      .subscribe();

    const pollTimer = setInterval(() => {
      loadExchangeData({ notifyOnChange: true });
    }, 4000);

    return () => {
      clearInterval(pollTimer);
      supabase.removeChannel(channel);
    };
  }, [session?.user?.id]);

  function triggerAlert(type, title, text) {
    setStatusBanner({ type, text });
    setPopupAlert({ type, title, text });
  }

  function showLiveTradeAlert(row, currentUserId) {
    if (!row?.id || !currentUserId) return;
    const st = String(row.status || '').toUpperCase();
    const eventKey = `${row.id}_${st}_${Boolean(row.seller_sent)}_${Boolean(
      row.buyer_confirmed
    )}`;
    if (seenTradeEventsRef.current.has(eventKey)) return;
    seenTradeEventsRef.current.add(eventKey);

    if (row.seller_id === currentUserId && st === 'AWAITING_TRANSFER_FROM_SELLER') {
      setPopupAlert({
        type: 'success',
        title: 'Order Picked — Send Transfer Proof',
        text: `Buyer picked ${row.quantity || ''} coins (${Number(
          row.total_usdt || 0
        ).toFixed(2)} USDT) on ${row.pair || ''}. Submit Hash + Screenshot in Active Trades.`,
      });
    } else if (
      row.buyer_id === currentUserId &&
      (st === 'TRANSFERRED' || Boolean(row.seller_sent))
    ) {
      setPopupAlert({
        type: 'success',
        title: 'Seller Marked Transferred',
        text: `Seller submitted transfer proof for ${row.quantity || ''} coins on ${
          row.pair || ''
        }. Confirm in Active Trades or it auto-completes in 2h.`,
      });
    } else if (
      (row.buyer_id === currentUserId || row.seller_id === currentUserId) &&
      (st === 'COMPLETED' || st === 'AUTO_COMPLETED')
    ) {
      setPopupAlert({
        type: 'success',
        title: 'Trade Completed',
        text: `${row.pair || ''} (${row.quantity || ''} coins) is ${st}.`,
      });
    } else if (
      (row.buyer_id === currentUserId || row.seller_id === currentUserId) &&
      st === 'CANCELLED'
    ) {
      const reason = getItemRejectionReason(row, `trade_${row.id}`);
      setPopupAlert({
        type: 'error',
        title: 'Trade Cancelled / Rejected by Admin',
        text: `${row.pair || ''} (${row.quantity || ''} coins) was cancelled.${
          reason ? ` Reason: ${reason}` : ''
        }`,
      });
    }
  }

  function getOrderCreatorFullName(ord) {
    const creatorId =
      ord?.creator_id || ord?.user_id || ord?.buyer_id || ord?.seller_id || '';
    const kycName = creatorId ? kycNameByUserId[creatorId] : '';
    const profileName = creatorId ? userNameById[creatorId] : '';
    const rawName =
      ord?.kyc_full_name ||
      ord?.creator_full_name ||
      kycName ||
      profileName ||
      ord?.creator_name ||
      ord?.buyer_name ||
      ord?.seller_name ||
      'Verified Trader';

    if (String(rawName).includes('@')) {
      return profileName || kycName || String(rawName).split('@')[0];
    }
    return String(rawName).trim();
  }

  function getUserCompletionStats(userId) {
    if (!userId) {
      return { total: 0, completed: 0, disputes: 0, rate: 100 };
    }
    const base = userStatsById[userId] || {
      total: 0,
      completed: 0,
      disputes: 0,
      rate: 100,
    };
    const rawDisp = rawDisputeCountById[userId] ?? base.disputes;
    const adj = Number(warningAdjByUserId[userId] || 0);
    return {
      ...base,
      disputes: Math.max(0, rawDisp + adj),
    };
  }

  function handleAdminSaveSupportSettings(e) {
    e.preventDefault();
    if (!isAdmin) return;
    const cleanLink = supportLinkInput.trim();
    const cleanLabel = supportLabelInput.trim() || DEFAULT_SUPPORT_LABEL;

    if (!cleanLink || !/^https?:\/\//i.test(cleanLink)) {
      triggerAlert(
        'error',
        'Invalid Support Link',
        'Enter a valid link starting with https:// (for Telegram, WhatsApp, or Discord).'
      );
      return;
    }

    setSupportLink(cleanLink);
    setSupportLabel(cleanLabel);
    triggerAlert(
      'success',
      'Customer Service Updated',
      'Customer service link and title saved for users.'
    );
  }

  function handleAdminAddPair(e) {
    e.preventDefault();
    if (!isAdmin) return;
    const raw = newPairInput.trim().toUpperCase().replace(/\s+/g, '');
    if (!raw) {
      triggerAlert('error', 'Invalid Pair', 'Enter a trading pair (for example: BNB/USDT).');
      return;
    }
    const formatted = raw.includes('/') ? raw : `${raw}/USDT`;
    if (pairs.includes(formatted)) {
      triggerAlert('error', 'Duplicate Pair', `${formatted} already exists in pairs.`);
      return;
    }
    setPairs((prev) => [...prev, formatted]);
    setNewPairInput('');
    triggerAlert('success', 'Pair Added', `Added new pair ${formatted}.`);
  }

  function handleAdminRemovePair(pairToRemove) {
    if (!isAdmin) return;
    if (pairs.length <= 1) {
      triggerAlert('error', 'Minimum Pair Required', 'At least one trading pair must remain active.');
      return;
    }
    const nextPairs = pairs.filter((p) => p !== pairToRemove);
    setPairs(nextPairs);
    if (selectedPair === pairToRemove) {
      setSelectedPair(nextPairs[0]);
    }
    triggerAlert('success', 'Pair Removed', `Removed pair ${pairToRemove}.`);
  }

  function handleAdminSaveFeeSettings(e) {
    e.preventDefault();
    if (!isAdmin) return;
    const parsedFeeVal = parseFloat(feeValueInput);
    const parsedWithdrawFee = parseFloat(withdrawFeeInput);

    if (
      Number.isNaN(parsedFeeVal) ||
      parsedFeeVal < 0 ||
      Number.isNaN(parsedWithdrawFee) ||
      parsedWithdrawFee < 0
    ) {
      triggerAlert(
        'error',
        'Invalid Fee Values',
        'Enter valid non-negative numbers for trade fee and withdrawal fee.'
      );
      return;
    }

    const nextFeeType = ['PERCENTAGE', 'FIXED_USDT'].includes(
      String(feeTypeInput).toUpperCase()
    )
      ? String(feeTypeInput).toUpperCase()
      : DEFAULT_FEE_TYPE;

    const nextMode = ['SPLIT_50_50', 'BUYER_ALL', 'SELLER_ALL'].includes(
      String(feeModeInput).toUpperCase()
    )
      ? String(feeModeInput).toUpperCase()
      : DEFAULT_FEE_MODE;

    setFeeType(nextFeeType);
    setFeeValue(Number(parsedFeeVal.toFixed(4)));
    setFeeMode(nextMode);
    setWithdrawFeeUsdt(Number(parsedWithdrawFee.toFixed(4)));

    const feeDesc =
      nextFeeType === 'PERCENTAGE'
        ? `${parsedFeeVal.toFixed(2)}% of trade amount`
        : `${parsedFeeVal.toFixed(4)} USDT fixed`;

    triggerAlert(
      'success',
      'Fees Saved',
      `Trade fee: ${feeDesc} (${nextMode}) · Withdrawal fee: ${parsedWithdrawFee.toFixed(4)} USDT.`
    );
  }

  async function finalizeTradeSettlement(tr, mode = 'CONFIRMED') {
    const { data: latestTrade } = await supabase
      .from('trades')
      .select('*')
      .eq('id', tr.id)
      .maybeSingle();

    const activeRow = latestTrade || tr;
    const currentStatus = String(activeRow?.status || '').toUpperCase();
    const alreadySettled =
      currentStatus === 'COMPLETED' ||
      currentStatus === 'AUTO_COMPLETED' ||
      Boolean(activeRow?.buyer_confirmed);

    if (alreadySettled) {
      return;
    }

    const tradeAmt =
      Number(
        activeRow?.total_usdt ??
          Number(activeRow?.quantity || 0) * Number(activeRow?.price_per_coin || 0)
      ) || 0;
    const tradeFeeTotal =
      typeof activeRow?.fee_usdt === 'number'
        ? activeRow.fee_usdt
        : computeTotalTradeFeeUsdt(tradeAmt, feeType, feeValue);
    const tradeFeeMode = activeRow?.fee_mode || feeMode;
    const { buyerFee, sellerFee } = computeSideFees(tradeFeeTotal, tradeFeeMode);

    const buyerId = activeRow?.buyer_id || null;
    const buyerEmail = activeRow?.buyer_email || null;
    const sellerId = activeRow?.seller_id || null;
    const sellerEmail = activeRow?.seller_email || null;

    const updatedRow = await updateWithFallback('trades', 'id', activeRow.id, {
      buyer_confirmed: true,
      status: mode === 'AUTO_CONFIRMED' ? 'AUTO_COMPLETED' : 'COMPLETED',
      updated_at: new Date().toISOString(),
    });

    if (!updatedRow) return;

    if ((buyerId || buyerEmail) && (tradeAmt > 0 || buyerFee > 0)) {
      await adjustUserBalance(
        buyerId,
        buyerEmail,
        'Buyer',
        -(tradeAmt + buyerFee)
      );
    }

    if ((sellerId || sellerEmail) && tradeAmt > 0) {
      await adjustUserBalance(
        sellerId,
        sellerEmail,
        'Seller',
        tradeAmt - sellerFee
      );
    }

    if (buyerEmail) {
      await sendEmailNotification(
        buyerEmail,
        `Trade Completed (${activeRow.pair || 'OTC'})`,
        `Your trade for ${Number(activeRow.quantity || 0)} coins (${tradeAmt.toFixed(
          2
        )} USDT) on ${activeRow.pair || ''} is now COMPLETED.`
      );
    }
    if (sellerEmail) {
      await sendEmailNotification(
        sellerEmail,
        `Trade Completed (${activeRow.pair || 'OTC'})`,
        `Your trade for ${Number(activeRow.quantity || 0)} coins (${tradeAmt.toFixed(
          2
        )} USDT) on ${activeRow.pair || ''} is now COMPLETED.`
      );
    }
  }

  useEffect(() => {
    if (!matchedTradeItems.length) return;

    matchedTradeItems.forEach((tr) => {
      const stUpper = String(tr.status || '').toUpperCase();
      const isFinished =
        stUpper === 'COMPLETED' ||
        stUpper === 'AUTO_COMPLETED' ||
        stUpper === 'CANCELLED' ||
        stUpper === 'DISPUTED' ||
        Boolean(tr.buyer_confirmed);

      if (isFinished || autoCompletingIds[tr.id]) return;

      const deadline = getTradeDeadlineMs(tr);
      if (nowMs >= deadline) {
        setAutoCompletingIds((prev) => ({ ...prev, [tr.id]: true }));
        finalizeTradeSettlement(tr, 'AUTO_CONFIRMED')
          .then(() => {
            triggerAlert(
              'success',
              'Auto-Completed (2h Timer)',
              `2-hour timer expired on ${tr.pair || 'trade'} — auto-confirmed and settled.`
            );
            loadExchangeData({ notifyOnChange: false });
          })
          .catch(() => {})
          .finally(() => {
            setAutoCompletingIds((prev) => {
              const copy = { ...prev };
              delete copy[tr.id];
              return copy;
            });
          });
      }
    });
  }, [nowMs, matchedTradeItems, autoCompletingIds]);

  async function uploadProofWithFallback(file, filePath) {
    const { error: primaryErr } = await supabase.storage
      .from(STORAGE_BUCKET)
      .upload(filePath, file, {
        contentType: file.type,
        upsert: false,
      });

    if (!primaryErr) {
      const { data: pubPrimary } = supabase.storage
        .from(STORAGE_BUCKET)
        .getPublicUrl(filePath);
      return pubPrimary?.publicUrl || null;
    }

    const { error: fallbackErr } = await supabase.storage
      .from(FALLBACK_PROOF_BUCKET)
      .upload(filePath, file, {
        contentType: file.type,
        upsert: false,
      });

    if (fallbackErr) {
      throw primaryErr;
    }

    const { data: pubFallback } = supabase.storage
      .from(FALLBACK_PROOF_BUCKET)
      .getPublicUrl(filePath);
    return pubFallback?.publicUrl || null;
  }

  async function loadExchangeData({ notifyOnChange = false } = {}) {
    const seq = ++loadSeqRef.current;
    const requestedPairNorm = normalizePair(
      selectedPairRef.current || INITIAL_PAIRS[0]
    );
    const activePairsList = pairsRef.current;

    if (!notifyOnChange) {
      setLoadingData(true);
    }
    try {
      const kycMap = {};
      const usersMap = {};
      const rawDispMap = {};
      const statsMap = {};

      const { data: approvedKycRows } = await supabase
        .from('kyc_verifications')
        .select('user_id, full_name, status, created_at')
        .order('created_at', { ascending: false });

      if (seq !== loadSeqRef.current) return;

      if (Array.isArray(approvedKycRows)) {
        approvedKycRows.forEach((row) => {
          if (row.user_id && row.full_name && !kycMap[row.user_id]) {
            kycMap[row.user_id] = String(row.full_name).trim();
          }
        });
      }

      const { data: publicUsersRows } = await supabase
        .from('app_users')
        .select('*')
        .order('created_at', { ascending: false });

      if (seq !== loadSeqRef.current) return;

      if (Array.isArray(publicUsersRows)) {
        publicUsersRows.forEach((row) => {
          if (row.id && row.name) {
            usersMap[row.id] = String(row.name).trim();
          }
        });
      }

      const { data: allTradesForStats } = await supabase
        .from('trades')
        .select('id, buyer_id, seller_id, status, buyer_confirmed, dispute_against_user_id');

      if (seq !== loadSeqRef.current) return;

      if (Array.isArray(allTradesForStats)) {
        const ensureStats = (uid) => {
          if (!uid) return null;
          if (!statsMap[uid]) {
            statsMap[uid] = { total: 0, completed: 0, disputes: 0, rate: 100 };
          }
          return statsMap[uid];
        };

        allTradesForStats.forEach((t) => {
          const st = String(t.status || '').toUpperCase();
          const isDone =
            st === 'COMPLETED' || st === 'AUTO_COMPLETED' || Boolean(t.buyer_confirmed);
          const isCancelled = st === 'CANCELLED';
          const isDisputed = st === 'DISPUTED';

          [t.buyer_id, t.seller_id].forEach((uid) => {
            const entry = ensureStats(uid);
            if (!entry) return;
            if (isDone || isCancelled || isDisputed) {
              entry.total += 1;
              if (isDone) entry.completed += 1;
            }
          });

          if (isDisputed) {
            const targetDisputeUser =
              t.dispute_against_user_id || t.seller_id || t.buyer_id;
            if (targetDisputeUser) {
              rawDispMap[targetDisputeUser] = (rawDispMap[targetDisputeUser] || 0) + 1;
            }
          }
        });

        Object.keys(statsMap).forEach((uid) => {
          const s = statsMap[uid];
          const rawD = rawDispMap[uid] || 0;
          const adjD = Number(warningAdjByUserId[uid] || 0);
          s.disputes = Math.max(0, rawD + adjD);
          s.rate =
            s.total > 0 ? Math.round((s.completed / s.total) * 100) : 100;
        });
      }

      setKycNameByUserId(kycMap);
      setUserNameById(usersMap);
      setRawDisputeCountById(rawDispMap);
      setUserStatsById(statsMap);

      const { data: allOpenOrders, error: ordersError } = await supabase
        .from('orders')
        .select('*')
        .order('created_at', { ascending: false });

      if (seq !== loadSeqRef.current) return;

      if (!ordersError && Array.isArray(allOpenOrders)) {
        const countsMap = {};
        activePairsList.forEach((p) => {
          countsMap[normalizePair(p)] = 0;
        });
        allOpenOrders.forEach((o) => {
          const isOpen =
            String(o.status || 'OPEN').trim().toUpperCase() === 'OPEN' &&
            getOrderQty(o) > 0;
          const ordPairNorm = normalizePair(o.pair);
          if (isOpen && ordPairNorm) {
            countsMap[ordPairNorm] = (countsMap[ordPairNorm] || 0) + 1;
          }
        });
        const formattedCounts = {};
        activePairsList.forEach((p) => {
          formattedCounts[p] = countsMap[normalizePair(p)] || 0;
        });
        setAllPairsOrdersCount(formattedCounts);

        const latestPairNorm = normalizePair(selectedPairRef.current);
        if (latestPairNorm === requestedPairNorm) {
          const pairFiltered = allOpenOrders.filter((o) => {
            const isOpen =
              String(o.status || 'OPEN').trim().toUpperCase() === 'OPEN' &&
              getOrderQty(o) > 0;
            return isOpen && normalizePair(o.pair) === latestPairNorm;
          });
          setOrders(pairFiltered);
        }
      } else {
        setOrders([]);
        setAllPairsOrdersCount({});
      }

      if (session?.user?.id) {
        const isCurrentAdmin =
          Boolean(session?.user?.email) &&
          session.user.email.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase();

        const { data: latestKyc } = await supabase
          .from('kyc_verifications')
          .select('*')
          .eq('user_id', session.user.id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (seq !== loadSeqRef.current) return;

        setKycRecord(latestKyc || null);
        if (latestKyc?.full_name) setKycFullName(latestKyc.full_name);
        if (latestKyc?.id_number) setKycIdNumber(latestKyc.id_number);

        const st = String(latestKyc?.status || '').toUpperCase();
        const passwordAlreadySet = Boolean(session?.user?.user_metadata?.password_set);

        if (isCurrentAdmin || st === 'APPROVED') {
          setShowKycPopup(false);
        } else if (!latestKyc && passwordAlreadySet) {
          setShowKycPopup(true);
        } else if (st === 'REJECTED') {
          setShowKycPopup(true);
        }

        const { data: myDepRows } = await supabase
          .from('deposits')
          .select('*')
          .eq('user_id', session.user.id)
          .order('created_at', { ascending: false });
        if (seq !== loadSeqRef.current) return;
        setUserDeposits(Array.isArray(myDepRows) ? myDepRows : []);

        try {
          const { data: myWdRows } = await supabase
            .from('withdrawals')
            .select('*')
            .eq('user_id', session.user.id)
            .order('created_at', { ascending: false });
          if (seq !== loadSeqRef.current) return;
          setUserWithdrawals(Array.isArray(myWdRows) ? myWdRows : []);
        } catch {
          setUserWithdrawals([]);
        }

        const userProfile = await fetchUserBalanceRecord(
          session.user.id,
          session.user.email
        );
        if (seq !== loadSeqRef.current) return;

        const rawUserDisputes = rawDispMap[session.user.id] || 0;
        const adjUserDisputes = Number(warningAdjByUserId[session.user.id] || 0);
        const effUserDisputes = Math.max(0, rawUserDisputes + adjUserDisputes);
        const isLiftedForUser = Boolean(liftedUserIds[session.user.id]);

        if (
          !isCurrentAdmin &&
          !isLiftedForUser &&
          effUserDisputes >= MAX_DISPUTES_BEFORE_SUSPEND &&
          userProfile?.id &&
          !userProfile?.is_suspended
        ) {
          await updateWithFallback('app_users', 'id', userProfile.id, {
            is_suspended: true,
            suspended_by_disputes: true,
          });
        }

        if (userProfile) {
          const bal =
            Number(
              userProfile.available_balance ??
                userProfile.balance ??
                userProfile.usdt_balance ??
                0
            ) || 0;
          const activeTimed =
            !isLiftedForUser && parseTimestampMs(userProfile.suspended_until) > Date.now();
          setAvailableBalance(bal);
          setProfileRecord({
            ...userProfile,
            suspended_until: isLiftedForUser ? null : userProfile.suspended_until,
            is_suspended:
              !isLiftedForUser &&
              (Boolean(userProfile.is_suspended) ||
                activeTimed ||
                effUserDisputes >= MAX_DISPUTES_BEFORE_SUSPEND),
          });
          setProfileNameInput(
            latestKyc?.full_name ||
              userProfile.name ||
              (session.user.email ? String(session.user.email).split('@')[0] : '')
          );
          setProfileBep20Input(userProfile.bep20_address || '');
          setProfileAvatarUrl(userProfile.avatar_url || '');
          if (userProfile.last_appeal_message) {
            setAppealText(userProfile.last_appeal_message);
          }
        } else {
          setAvailableBalance(0);
          setProfileRecord(null);
          setProfileNameInput(
            latestKyc?.full_name ||
              (session.user.email ? String(session.user.email).split('@')[0] : '')
          );
        }

        const { data: matchedTrades } = await supabase
          .from('trades')
          .select('*')
          .or(`buyer_id.eq.${session.user.id},seller_id.eq.${session.user.id}`)
          .order('created_at', { ascending: false });

        if (seq !== loadSeqRef.current) return;

        if (notifyOnChange && Array.isArray(matchedTrades)) {
          matchedTrades.forEach((row) => showLiveTradeAlert(row, session.user.id));
        }

        const { data: userOrders } = await supabase
          .from('orders')
          .select('*')
          .or(
            `user_id.eq.${session.user.id},creator_id.eq.${session.user.id},buyer_id.eq.${session.user.id},seller_id.eq.${session.user.id}`
          )
          .order('created_at', { ascending: false });

        if (seq !== loadSeqRef.current) return;

        const combinedList = [];
        if (Array.isArray(matchedTrades)) {
          matchedTrades.forEach((t) =>
            combinedList.push({ ...t, _recordType: 'MATCHED_TRADE' })
          );
        }
        if (Array.isArray(userOrders)) {
          userOrders.forEach((o) =>
            combinedList.push({ ...o, _recordType: 'ORDER_LISTING' })
          );
        }
        setTrades(combinedList);

        const nextHashes = {};
        const nextSellerReplies = {};
        const nextSellerDisputeHashes = {};
        if (Array.isArray(matchedTrades)) {
          matchedTrades.forEach((t) => {
            if (t.tx_hash) {
              nextHashes[t.id] = t.tx_hash;
              nextSellerDisputeHashes[t.id] = t.tx_hash;
            }
            if (t.seller_dispute_response) {
              nextSellerReplies[t.id] = t.seller_dispute_response;
            }
          });
        }
        setTradeHashInputs((prev) => ({ ...nextHashes, ...prev }));
        setSellerDisputeReplyInputs((prev) => ({ ...nextSellerReplies, ...prev }));
        setSellerDisputeHashInputs((prev) => ({ ...nextSellerDisputeHashes, ...prev }));

        if (isCurrentAdmin) {
          const { data: depRows } = await supabase
            .from('deposits')
            .select('*')
            .order('created_at', { ascending: false });

          if (seq !== loadSeqRef.current) return;
          setPendingDeposits(Array.isArray(depRows) ? depRows : []);

          const { data: tradesAll } = await supabase
            .from('trades')
            .select('*')
            .order('created_at', { ascending: false });

          if (seq !== loadSeqRef.current) return;
          setAllTradesAdmin(Array.isArray(tradesAll) ? tradesAll : []);

          const { data: kycAll } = await supabase
            .from('kyc_verifications')
            .select('*')
            .order('created_at', { ascending: false });

          if (seq !== loadSeqRef.current) return;
          setKycSubmissionsAdmin(Array.isArray(kycAll) ? kycAll : []);

          try {
            const { data: wdRows } = await supabase
              .from('withdrawals')
              .select('*')
              .order('created_at', { ascending: false });
            if (seq !== loadSeqRef.current) return;
            setWithdrawalsAdmin(Array.isArray(wdRows) ? wdRows : []);
          } catch {
            setWithdrawalsAdmin([]);
          }

          if (Array.isArray(publicUsersRows)) {
            setUsersList(publicUsersRows);
            const nextMap = {};
            publicUsersRows.forEach((u) => {
              const rowKey = u.id;
              if (rowKey) {
                nextMap[rowKey] = String(
                  u.available_balance ?? u.balance ?? u.usdt_balance ?? 0
                );
              }
            });
            setBalanceInputs(nextMap);
          } else {
            setUsersList([]);
          }
        } else {
          setPendingDeposits([]);
          setAllTradesAdmin([]);
          setKycSubmissionsAdmin([]);
          setWithdrawalsAdmin([]);
          setUsersList([]);
        }
      } else {
        setShowKycPopup(false);
        setShowSetPasswordModal(false);
        setKycRecord(null);
        setProfileRecord(null);
        setAvailableBalance(0);
        setTrades([]);
        setUserDeposits([]);
        setUserWithdrawals([]);
        setAllTradesAdmin([]);
        setPendingDeposits([]);
        setKycSubmissionsAdmin([]);
        setWithdrawalsAdmin([]);
        setUsersList([]);
      }
    } catch (err) {
      if (seq === loadSeqRef.current) {
        setStatusBanner({
          type: 'error',
          text: err?.message || 'Unable to load data from Supabase.',
        });
      }
    } finally {
      if (!notifyOnChange && seq === loadSeqRef.current) {
        setLoadingData(false);
      }
    }
  }

  async function handleCancelOwnOpenOrder(ord) {
    if (!session?.user?.id || !ord?.id) return;
    const isOwnOrder =
      ord.user_id === session.user.id || ord.creator_id === session.user.id;
    if (!isOwnOrder) return;

    setCancellingOrderId(ord.id);
    try {
      await updateWithFallback('orders', 'id', ord.id, {
        status: 'CANCELLED',
        updated_at: new Date().toISOString(),
      });
      if (selectedOrderToTake?.id === ord.id) {
        setSelectedOrderToTake(null);
      }
      triggerAlert(
        'success',
        'Order Cancelled',
        'Your open order has been cancelled. You can place a new order anytime.'
      );
      await loadExchangeData({ notifyOnChange: false });
    } catch (err) {
      triggerAlert(
        'error',
        'Cancel Failed',
        err?.message || 'Failed to cancel open order.'
      );
    } finally {
      setCancellingOrderId(null);
    }
  }

  async function handleRaiseDispute(tr) {
    if (!session?.user?.id || !isKycApproved) return;
    if (!tr.buyer_id || tr.buyer_id !== session.user.id) {
      triggerAlert(
        'error',
        'Buyer Only',
        'Only the buyer can raise a dispute on a picked trade.'
      );
      return;
    }

    const reason = (disputeReasonInputs[tr.id] || '').trim();
    if (!reason) {
      triggerAlert(
        'error',
        'Dispute Reason Required',
        'Please enter clear details and reasons for why you are applying this dispute.'
      );
      return;
    }

    const counterpartId = tr.seller_id || null;

    setSubmittingTradeAction(tr.id);
    try {
      await updateWithFallback('trades', 'id', tr.id, {
        status: 'DISPUTED',
        dispute_reason: reason,
        dispute_raised_by: session.user.id,
        dispute_against_user_id: counterpartId,
        updated_at: new Date().toISOString(),
      });

      const counterpartDisputes =
        (counterpartId ? getUserCompletionStats(counterpartId).disputes : 0) + 1;
      if (counterpartId && counterpartDisputes >= MAX_DISPUTES_BEFORE_SUSPEND) {
        setLiftedUserIds((prev) => {
          const copy = { ...prev };
          delete copy[counterpartId];
          return copy;
        });
        const cpProfile = await fetchUserBalanceRecord(counterpartId, null);
        if (cpProfile?.id) {
          await updateWithFallback('app_users', 'id', cpProfile.id, {
            is_suspended: true,
            suspended_by_disputes: true,
          });
        }
      }

      if (tr.seller_email) {
        await sendEmailNotification(
          tr.seller_email,
          `Dispute Raised on Trade (${tr.pair || 'OTC'}) — Submit Your Details`,
          `Buyer raised a dispute on ${tr.pair || ''} (${Number(
            tr.quantity || 0
          )} coins). Reason: "${reason}". Please open Active Trades and submit your response and transaction hash.`
        );
      }

      await sendEmailNotification(
        ADMIN_EMAIL,
        `Trade Disputed by Buyer (${tr.pair || 'OTC'})`,
        `Buyer raised dispute on trade ${tr.id} (${tr.pair || ''}). Reason: "${reason}". Tx Hash: ${
          tr.tx_hash || 'N/A'
        }`
      );

      setDisputeReasonInputs((prev) => ({ ...prev, [tr.id]: '' }));
      triggerAlert(
        'success',
        'Dispute Submitted',
        'Dispute reason submitted. Seller has been prompted to submit their response and transaction hash.'
      );
      await loadExchangeData({ notifyOnChange: false });
    } catch (err) {
      triggerAlert('error', 'Dispute Failed', err?.message || 'Failed to raise dispute.');
    } finally {
      setSubmittingTradeAction(null);
    }
  }

  async function handleSellerSubmitDisputeDetails(tr) {
    if (!session?.user?.id || !isKycApproved) return;
    if (tr.seller_id !== session.user.id) return;

    const replyText = (sellerDisputeReplyInputs[tr.id] || '').trim();
    const hashText = (
      sellerDisputeHashInputs[tr.id] ||
      tradeHashInputs[tr.id] ||
      tr.tx_hash ||
      ''
    ).trim();

    if (!replyText) {
      triggerAlert(
        'error',
        'Seller Details Required',
        'Please enter your explanation/details regarding this dispute.'
      );
      return;
    }

    if (!hashText) {
      triggerAlert(
        'error',
        'Transaction Hash Required',
        'Please enter the Transaction Hash so Admin can verify it on the blockchain.'
      );
      return;
    }

    setSubmittingTradeAction(tr.id);
    try {
      await updateWithFallback('trades', 'id', tr.id, {
        seller_dispute_response: replyText,
        seller_dispute_responded_at: new Date().toISOString(),
        tx_hash: hashText,
        updated_at: new Date().toISOString(),
      });

      setTradeHashInputs((prev) => ({ ...prev, [tr.id]: hashText }));

      await sendEmailNotification(
        ADMIN_EMAIL,
        `Seller Dispute Details Submitted (${tr.pair || 'OTC'})`,
        `Seller submitted dispute response on trade ${tr.id}: "${replyText}" | Tx Hash: ${hashText}`
      );

      triggerAlert(
        'success',
        'Details & Hash Saved',
        'Your dispute details and transaction hash are now visible to Admin.'
      );
      await loadExchangeData({ notifyOnChange: false });
    } catch (err) {
      triggerAlert(
        'error',
        'Submission Failed',
        err?.message || 'Failed to save seller dispute details.'
      );
    } finally {
      setSubmittingTradeAction(null);
    }
  }

  async function handleSubmitLastAppeal(e) {
    e.preventDefault();
    if (!session?.user?.id) return;
    const cleanAppeal = appealText.trim();
    if (!cleanAppeal) {
      triggerAlert('error', 'Appeal Required', 'Please write your final appeal explanation.');
      return;
    }

    setSubmittingAppeal(true);
    try {
      const targetProfile =
        profileRecord || (await fetchUserBalanceRecord(session.user.id, session.user.email));
      const fullName =
        kycRecord?.full_name ||
        profileNameInput.trim() ||
        targetProfile?.name ||
        session.user.email ||
        'User';

      if (targetProfile?.id) {
        await updateWithFallback('app_users', 'id', targetProfile.id, {
          last_appeal_message: cleanAppeal,
          last_appeal_submitted_at: new Date().toISOString(),
          appeal_status: 'PENDING_ADMIN_REVIEW',
        });
      }

      await sendEmailNotification(
        ADMIN_EMAIL,
        `Last Appeal Submitted: ${fullName}`,
        `${fullName} (${session.user.email || ''}) submitted a last appeal after reaching ${currentUserStats.disputes} disputes: "${cleanAppeal}"`
      );

      triggerAlert(
        'success',
        'Last Appeal Sent',
        'Your final appeal has been submitted to Admin for review.'
      );
      await loadExchangeData({ notifyOnChange: false });
    } catch (err) {
      triggerAlert('error', 'Appeal Failed', err?.message || 'Failed to submit appeal.');
    } finally {
      setSubmittingAppeal(false);
    }
  }

  async function handleAdminAdjustWarnings(userRow, mode = 'MINUS_ONE') {
    if (!isAdmin || !userRow?.id) return;
    const uid = userRow.id;
    const currentDisp = getUserCompletionStats(uid).disputes;
    const rawDisp = rawDisputeCountById[uid] || 0;
    const currentAdj = Number(warningAdjByUserId[uid] || 0);

    let nextAdj = currentAdj;
    if (mode === 'MINUS_ONE') {
      if (currentDisp <= 0) {
        triggerAlert('success', 'Already 0 Warnings', 'Warnings/disputes count is already 0.');
        return;
      }
      nextAdj = currentAdj - 1;
    } else if (mode === 'RESET_ZERO') {
      nextAdj = -rawDisp;
    }

    const nextEffectiveWarnings = Math.max(0, rawDisp + nextAdj);
    const shouldLiftSuspension = nextEffectiveWarnings < MAX_DISPUTES_BEFORE_SUSPEND;

    setUpdatingAdmin(true);
    try {
      setWarningAdjByUserId((prev) => ({
        ...prev,
        [uid]: nextAdj,
      }));

      if (shouldLiftSuspension) {
        setLiftedUserIds((prev) => ({
          ...prev,
          [uid]: true,
        }));
      }

      setUsersList((prev) =>
        prev.map((item) =>
          item.id === uid
            ? {
                ...item,
                ...(shouldLiftSuspension
                  ? {
                      is_suspended: false,
                      suspended_by_disputes: false,
                      suspended_until: null,
                      appeal_status: 'WARNINGS_REDUCED_BY_ADMIN',
                    }
                  : {}),
              }
            : item
        )
      );

      try {
        await updateWithFallback('app_users', 'id', uid, {
          ...(shouldLiftSuspension
            ? {
                is_suspended: false,
                suspended_by_disputes: false,
                suspended_until: null,
                appeal_status: 'WARNINGS_REDUCED_BY_ADMIN',
              }
            : {}),
        });
      } catch {
        // Local override still applied
      }

      if (userRow.email) {
        await sendEmailNotification(
          userRow.email,
          'Account Warnings Updated by Admin',
          `Admin updated your warnings/disputes count to ${nextEffectiveWarnings}/${MAX_DISPUTES_BEFORE_SUSPEND}.`
        );
      }

      triggerAlert(
        'success',
        'Warnings Updated',
        `Warnings/disputes reduced to ${nextEffectiveWarnings}/${MAX_DISPUTES_BEFORE_SUSPEND}${
          shouldLiftSuspension ? ' and trading suspension lifted.' : '.'
        }`
      );
      await loadExchangeData({ notifyOnChange: false });
    } catch (err) {
      triggerAlert('error', 'Update Failed', err?.message || 'Failed to update warnings.');
    } finally {
      setUpdatingAdmin(false);
    }
  }

  async function handleAdminReinstateUser(userRow) {
    if (!isAdmin || !userRow?.id) return;
    const uid = userRow.id;
    const rawDisp = rawDisputeCountById[uid] || 0;
    const currentAdj = Number(warningAdjByUserId[uid] || 0);
    const currentEff = Math.max(0, rawDisp + currentAdj);

    const safeAdj =
      currentEff >= MAX_DISPUTES_BEFORE_SUSPEND
        ? currentAdj - (currentEff - (MAX_DISPUTES_BEFORE_SUSPEND - 1))
        : currentAdj;

    setUpdatingAdmin(true);
    try {
      setWarningAdjByUserId((prev) => ({
        ...prev,
        [uid]: safeAdj,
      }));

      setLiftedUserIds((prev) => ({
        ...prev,
        [uid]: true,
      }));

      setUsersList((prev) =>
        prev.map((item) =>
          item.id === uid
            ? {
                ...item,
                is_suspended: false,
                suspended_by_disputes: false,
                suspended_until: null,
                appeal_status: 'APPROVED_REINSTATED',
              }
            : item
        )
      );

      try {
        await updateWithFallback('app_users', 'id', uid, {
          is_suspended: false,
          suspended_by_disputes: false,
          suspended_until: null,
          appeal_status: 'APPROVED_REINSTATED',
        });
      } catch {
        // Local override still applied
      }

      if (userRow.email) {
        await sendEmailNotification(
          userRow.email,
          'Trading Suspension Lifted',
          'Admin lifted your trading suspension. Your OTC trading account is active again.'
        );
      }
      triggerAlert(
        'success',
        'Suspension Lifted',
        'Trading suspension lifted and cleared in database.'
      );
      await loadExchangeData({ notifyOnChange: false });
    } catch (err) {
      triggerAlert('error', 'Reinstate Failed', err?.message || 'Failed to lift suspension.');
    } finally {
      setUpdatingAdmin(false);
    }
  }

  async function handleSaveProfile(e) {
    e.preventDefault();
    if (!session?.user?.id) return;

    const cleanName = profileNameInput.trim();
    const cleanBep20 = profileBep20Input.trim();

    if (!cleanName) {
      triggerAlert('error', 'Name Required', 'Please enter your display name.');
      return;
    }

    setSavingProfile(true);
    setStatusBanner(null);

    try {
      let nextAvatar = profileAvatarUrl;
      if (avatarFile) {
        const ext = avatarFile.name.split('.').pop()?.toLowerCase() || 'png';
        const path = `avatars/${session.user.id}_${Date.now()}.${ext}`;
        nextAvatar = (await uploadProofWithFallback(avatarFile, path)) || nextAvatar;
      }

      const existing = await fetchUserBalanceRecord(
        session.user.id,
        session.user.email
      );

      const updates = {
        name: cleanName,
        bep20_address: cleanBep20,
        avatar_url: nextAvatar,
      };

      if (existing && existing.id) {
        await updateWithFallback('app_users', 'id', existing.id, updates);
      } else {
        await insertWithFallback('app_users', {
          id: session.user.id,
          email: session.user.email || '',
          available_balance: 0,
          balance: 0,
          usdt_balance: 0,
          ...updates,
        });
      }

      await supabase.auth.updateUser({
        data: {
          full_name: cleanName,
          avatar_url: nextAvatar,
          bep20_address: cleanBep20,
        },
      });

      setProfileAvatarUrl(nextAvatar);
      setAvatarFile(null);
      triggerAlert(
        'success',
        'Profile Updated',
        'Profile updated (name, avatar & BEP20 address saved).'
      );
      await loadExchangeData({ notifyOnChange: false });
    } catch (err) {
      triggerAlert('error', 'Profile Error', err?.message || 'Failed to save profile.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleRequestWithdrawal(e) {
    e.preventDefault();
    if (!session?.user?.id || !session?.user?.email) {
      triggerAlert('error', 'Sign In Required', 'Please sign in first.');
      return;
    }

    if (hasActiveTrade) {
      triggerAlert(
        'error',
        'Withdrawal Locked',
        'Withdrawal is locked while you have an active trade in escrow. Complete active trades first.'
      );
      return;
    }

    const amt = parseFloat(withdrawAmount);
    const addr = (profileBep20Input || profileRecord?.bep20_address || '').trim();
    const totalNeeded = Number((amt + withdrawFeeUsdt).toFixed(4));

    if (!amt || amt <= 0) {
      triggerAlert('error', 'Invalid Amount', 'Enter a valid withdrawal amount in USDT.');
      return;
    }

    if (!addr) {
      triggerAlert(
        'error',
        'BEP20 Missing',
        'Please add and save your BEP20 address in Profile before withdrawing.'
      );
      return;
    }

    if (!withdrawPassword) {
      triggerAlert('error', 'Password Required', 'Enter your account password to confirm withdrawal.');
      return;
    }

    if (!isAdmin && displayAvailableBalance < totalNeeded) {
      triggerAlert(
        'error',
        'Insufficient Balance',
        `Need ${totalNeeded.toFixed(
          4
        )} USDT (including ${withdrawFeeUsdt.toFixed(4)} USDT fee), available: ${displayAvailableBalance.toFixed(
          2
        )} USDT.`
      );
      return;
    }

    setSubmittingWithdraw(true);
    setStatusBanner(null);

    try {
      const { error: authErr } = await supabase.auth.signInWithPassword({
        email: session.user.email.trim(),
        password: withdrawPassword,
      });

      if (authErr) {
        throw new Error('Incorrect password. Withdrawal cancelled.');
      }

      const resolvedName =
        kycRecord?.full_name ||
        profileNameInput.trim() ||
        profileRecord?.name ||
        session.user.email.split('@')[0];

      await insertWithFallback('withdrawals', {
        id: generateUuid(),
        user_id: session.user.id,
        user_email: session.user.email,
        user_name: resolvedName,
        amount: amt,
        fee_usdt: withdrawFeeUsdt,
        total_deduct: totalNeeded,
        bep20_address: addr,
        status: 'PENDING',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });

      await sendEmailNotification(
        ADMIN_EMAIL,
        `New Withdrawal Request: ${amt.toFixed(2)} USDT`,
        `${resolvedName} (${session.user.email}) requested ${amt.toFixed(
          2
        )} USDT withdrawal to ${addr}.`
      );

      setWithdrawAmount('');
      setWithdrawPassword('');
      triggerAlert(
        'success',
        'Withdrawal Submitted',
        `Withdrawal request of ${amt.toFixed(
          2
        )} USDT (Fee: ${withdrawFeeUsdt.toFixed(4)} USDT) sent to Admin for manual payout & approval.`
      );
      await loadExchangeData({ notifyOnChange: false });
    } catch (err) {
      triggerAlert(
        'error',
        'Withdrawal Failed',
        err?.message || 'Failed to submit withdrawal request.'
      );
    } finally {
      setSubmittingWithdraw(false);
    }
  }

  async function handleAdminApproveWithdrawal(wd) {
    if (!isAdmin) return;
    const st = String(wd.status || 'PENDING').toUpperCase();
    if (st === 'APPROVED') return;

    setUpdatingAdmin(true);
    setStatusBanner(null);

    try {
      const amt = Number(wd.amount || 0) || 0;
      const fee = typeof wd.fee_usdt === 'number' ? wd.fee_usdt : withdrawFeeUsdt;
      const totalDeduct = Number((amt + fee).toFixed(4));

      await updateWithFallback('withdrawals', 'id', wd.id, {
        status: 'APPROVED',
        rejection_reason: '',
        updated_at: new Date().toISOString(),
      });

      if (wd.user_email) {
        await sendEmailNotification(
          wd.user_email,
          `Withdrawal Approved (${amt.toFixed(2)} USDT)`,
          `Your withdrawal of ${amt.toFixed(2)} USDT (Total deducted: ${totalDeduct.toFixed(
            4
          )} USDT) to ${wd.bep20_address} has been APPROVED.`
        );
      }

      triggerAlert(
        'success',
        'Withdrawal Approved',
        `Approved (${totalDeduct.toFixed(4)} USDT) for ${wd.user_email || wd.user_name || 'user'}. Moved to history.`
      );
      await loadExchangeData({ notifyOnChange: false });
    } catch (err) {
      triggerAlert('error', 'Approval Failed', err?.message || 'Failed to approve withdrawal.');
    } finally {
      setUpdatingAdmin(false);
    }
  }

  async function handleAdminRejectWithdrawal(wd) {
    if (!isAdmin) return;
    const reasonKey = `wd_${wd.id}`;
    const reasonText = (rejectReasonInputs[reasonKey] || '').trim();
    if (!reasonText) {
      triggerAlert(
        'error',
        'Rejection Reason Required',
        'Enter why this withdrawal is being rejected (for example: Blockchain not working).'
      );
      return;
    }

    setUpdatingAdmin(true);
    setStatusBanner(null);

    try {
      await updateWithFallback('withdrawals', 'id', wd.id, {
        status: 'REJECTED',
        rejection_reason: reasonText,
        updated_at: new Date().toISOString(),
      });

      setRejectionReasonsMap((prev) => ({
        ...prev,
        [reasonKey]: reasonText,
      }));
      setRejectReasonInputs((prev) => ({
        ...prev,
        [reasonKey]: '',
      }));

      if (wd.user_email) {
        await sendEmailNotification(
          wd.user_email,
          `Withdrawal Rejected`,
          `Your withdrawal request of ${Number(wd.amount || 0).toFixed(
            2
          )} USDT was REJECTED. Reason: ${reasonText}. You can submit a new withdrawal request.`
        );
      }

      triggerAlert(
        'success',
        'Withdrawal Rejected',
        `Withdrawal rejected with reason: "${reasonText}". User can resubmit a new request.`
      );
      await loadExchangeData({ notifyOnChange: false });
    } catch (err) {
      triggerAlert('error', 'Reject Failed', err?.message || 'Failed to reject withdrawal.');
    } finally {
      setUpdatingAdmin(false);
    }
  }

  async function handlePasswordSignIn(e) {
    e.preventDefault();
    setAuthMessage('');
    if (!authEmail.trim() || !authPassword) {
      setAuthMessage('Enter both email and password.');
      return;
    }

    setAuthBusy(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: authEmail.trim(),
        password: authPassword,
      });

      if (error) {
        setAuthMessage(error.message);
      } else if (data?.user) {
        await supabase.auth.updateUser({ data: { password_set: true } });
        setAuthPassword('');
        setAuthMessage('Signed in successfully.');
      }
    } finally {
      setAuthBusy(false);
    }
  }

  async function handlePasswordSignUp(e) {
    e.preventDefault();
    setAuthMessage('');
    if (!authEmail.trim() || !authPassword || authPassword.length < 6) {
      setAuthMessage('Enter a valid email and a password of at least 6 characters.');
      return;
    }

    setAuthBusy(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: authEmail.trim(),
        password: authPassword,
        options: {
          data: { password_set: true },
        },
      });

      if (error) {
        setAuthMessage(error.message);
      } else if (data?.session) {
        setAuthPassword('');
        setAuthMessage('Account created and signed in.');
      } else {
        setAuthMessage(
          'Account created. If email confirmation is ON in Supabase, turn Confirm email OFF in Supabase Auth settings to log in immediately.'
        );
      }
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleEmailOtpSignUp(e) {
    e.preventDefault();
    setAuthMessage('');
    if (!authEmail.trim()) {
      setAuthMessage('Enter your email address first.');
      return;
    }

    setAuthBusy(true);
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: authEmail.trim(),
        options: {
          emailRedirectTo: window.location.origin,
        },
      });

      if (error) {
        setAuthMessage(error.message);
      } else {
        setAuthMessage(
          'Email verification link sent. Open it to sign in and set your password.'
        );
      }
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleForgotPassword() {
    setAuthMessage('');
    if (!authEmail.trim()) {
      setAuthMessage('Enter your email above, then click Forgot Password.');
      return;
    }

    setAuthBusy(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(authEmail.trim(), {
        redirectTo: window.location.origin,
      });

      if (error) {
        setAuthMessage(error.message);
      } else {
        setAuthMessage('Password reset email sent. Check your inbox or spam folder.');
      }
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSaveNewPassword(e) {
    e.preventDefault();
    if (!newPassword || newPassword.length < 6) {
      triggerAlert('error', 'Weak Password', 'Password must be at least 6 characters long.');
      return;
    }

    if (newPassword !== confirmPassword) {
      triggerAlert('error', 'Mismatch', 'Password and confirm password do not match.');
      return;
    }

    setSavingPassword(true);
    setStatusBanner(null);

    try {
      const { data, error } = await supabase.auth.updateUser({
        password: newPassword,
        data: { password_set: true },
      });

      if (error) throw error;

      setNewPassword('');
      setConfirmPassword('');
      setShowSetPasswordModal(false);
      triggerAlert(
        'success',
        'Password Saved',
        'Password set! Next time you can log in directly with your email and password.'
      );

      const currentEmail = data?.user?.email || session?.user?.email || '';
      const isCurrentAdmin =
        Boolean(currentEmail) &&
        currentEmail.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase();
      if (!isCurrentAdmin && String(kycRecord?.status || '').toUpperCase() !== 'APPROVED') {
        setShowKycPopup(true);
      }
    } catch (err) {
      triggerAlert('error', 'Password Error', err?.message || 'Failed to save password.');
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
    if (activeTab === 'admin' || activeTab === 'profile') {
      setActiveTab('order_book');
    }
    setShowKycPopup(false);
    setShowSetPasswordModal(false);
    setPopupAlert(null);
    setStatusBanner(null);
  }

  async function uploadKycImage(file, tag) {
    const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
    const filePath = `${session.user.id}/${tag}_${Date.now()}.${ext}`;

    let bucketUsed = KYC_BUCKET;
    let { error: upErr } = await supabase.storage
      .from(KYC_BUCKET)
      .upload(filePath, file, {
        contentType: file.type,
        upsert: false,
      });

    if (upErr) {
      bucketUsed = FALLBACK_PROOF_BUCKET;
      const fallbackRes = await supabase.storage
        .from(FALLBACK_PROOF_BUCKET)
        .upload(`kyc/${filePath}`, file, {
          contentType: file.type,
          upsert: false,
        });
      if (fallbackRes.error) throw fallbackRes.error;
      const { data: pubFallback } = supabase.storage
        .from(FALLBACK_PROOF_BUCKET)
        .getPublicUrl(`kyc/${filePath}`);
      return pubFallback?.publicUrl || `kyc/${filePath}`;
    }

    const { data: signedData } = await supabase.storage
      .from(bucketUsed)
      .createSignedUrl(filePath, 60 * 60 * 24 * 30);

    return signedData?.signedUrl || filePath;
  }

  async function handleSubmitKyc(e) {
    e.preventDefault();
    if (!session?.user?.id) return;

    if (!kycFullName.trim() || !kycIdNumber.trim()) {
      triggerAlert('error', 'Missing Details', 'Please enter your full name and National ID number.');
      return;
    }

    if (!frontIdFile || !backIdFile || !selfieFile) {
      triggerAlert(
        'error',
        'Documents Required',
        'Please select ID card front, ID card back, and a selfie.'
      );
      return;
    }

    setSubmittingKyc(true);
    setStatusBanner(null);

    try {
      const [frontUrl, backUrl, selfieUrl] = await Promise.all([
        uploadKycImage(frontIdFile, 'id_front'),
        uploadKycImage(backIdFile, 'id_back'),
        uploadKycImage(selfieFile, 'selfie'),
      ]);

      await insertWithFallback('kyc_verifications', {
        id: generateUuid(),
        user_id: session.user.id,
        user_email: session.user.email || '',
        full_name: kycFullName.trim(),
        id_number: kycIdNumber.trim(),
        front_id_url: frontUrl,
        back_id_url: backUrl,
        selfie_url: selfieUrl,
        status: 'PENDING',
        rejection_reason: '',
      });

      await sendEmailNotification(
        ADMIN_EMAIL,
        `New KYC Request: ${kycFullName.trim()}`,
        `${kycFullName.trim()} (${session.user.email || session.user.id}) submitted KYC documents for approval.`
      );

      setFrontIdFile(null);
      setBackIdFile(null);
      setSelfieFile(null);
      setShowKycPopup(false);
      triggerAlert(
        'success',
        'KYC Submitted',
        'KYC Submitted — Waiting for Admin Approval. Trades remain locked until approved.'
      );
      await loadExchangeData({ notifyOnChange: false });
    } catch (err) {
      triggerAlert('error', 'KYC Upload Error', err?.message || 'Failed to submit KYC documents.');
    } finally {
      setSubmittingKyc(false);
    }
  }

  async function handleAdminKycAction(kycItem, nextStatus) {
    if (!isAdmin) return;
    const reasonKey = `kyc_${kycItem.id}`;
    const reasonText = (rejectReasonInputs[reasonKey] || '').trim();

    if (nextStatus === 'REJECTED' && !reasonText) {
      triggerAlert(
        'error',
        'Rejection Reason Required',
        'Enter why this KYC is being rejected (for example: Duplicate account, Suspicious, or Fake).'
      );
      return;
    }

    setUpdatingAdmin(true);
    setStatusBanner(null);

    try {
      await updateWithFallback('kyc_verifications', 'id', kycItem.id, {
        status: nextStatus,
        rejection_reason: nextStatus === 'REJECTED' ? reasonText : '',
        updated_at: new Date().toISOString(),
      });

      if (nextStatus === 'REJECTED') {
        setRejectionReasonsMap((prev) => ({
          ...prev,
          [reasonKey]: reasonText,
        }));
      }
      setRejectReasonInputs((prev) => ({
        ...prev,
        [reasonKey]: '',
      }));

      if (kycItem.user_email) {
        await sendEmailNotification(
          kycItem.user_email,
          `KYC ${nextStatus}`,
          nextStatus === 'REJECTED'
            ? `Your KYC verification for ${
                kycItem.full_name || 'your account'
              } was REJECTED. Reason: ${reasonText}. Please open KYC and submit again.`
            : `Your KYC verification for ${
                kycItem.full_name || 'your account'
              } is now APPROVED.`
        );
      }

      triggerAlert(
        'success',
        `KYC ${nextStatus}`,
        nextStatus === 'REJECTED'
          ? `KYC rejected with reason: "${reasonText}". User can resubmit KYC.`
          : `KYC marked as APPROVED for ${
              kycItem.full_name || kycItem.user_email || kycItem.user_id
            }. Moved to history.`
      );
      await loadExchangeData({ notifyOnChange: false });
    } catch (err) {
      triggerAlert('error', 'KYC Update Failed', err?.message || 'Failed to update KYC status.');
    } finally {
      setUpdatingAdmin(false);
    }
  }

  async function handlePostOrder(e) {
    e.preventDefault();
    if (!session?.user?.id) {
      triggerAlert('error', 'Sign In Required', 'Please sign in before posting an order.');
      return;
    }

    if (isTradeSuspended) {
      triggerAlert(
        'error',
        'Trading Suspended',
        isDisputeSuspended
          ? `Trading suspended after ${currentUserStats.disputes} disputes. Deposits & withdrawals remain open. Submit your Last Appeal in Profile or contact Customer Service.`
          : `Trading is suspended. Remaining: ${formatRemainingTime(
              suspendedUntilMs - Date.now()
            )}. Deposits & withdrawals remain open.`
      );
      return;
    }

    if (!isKycApproved) {
      setShowKycPopup(true);
      triggerAlert(
        'error',
        'KYC Required',
        isKycPending
          ? 'KYC is pending admin approval. Trades unlock once approved.'
          : 'Complete ID card (front & back) and selfie verification first to activate trades.'
      );
      return;
    }

    const price = parseFloat(pricePerCoin);
    const qty = parseFloat(coinQuantity);

    if (!price || price <= 0 || !qty || qty <= 0) {
      triggerAlert('error', 'Invalid Order', 'Enter a valid price and coin quantity.');
      return;
    }

    if (orderSide === 'buy' && !receivingWallet.trim()) {
      triggerAlert(
        'error',
        'Wallet Required',
        'Enter a receiving coin wallet address for your buy order.'
      );
      return;
    }

    setSubmittingOrder(true);
    setStatusBanner(null);

    try {
      const fullKycName =
        kycRecord?.full_name ||
        kycNameByUserId[session.user.id] ||
        profileNameInput.trim() ||
        session.user.email ||
        'Verified Trader';

      const grossUsdt = price * qty;
      const orderFeeTotal = computeTotalTradeFeeUsdt(grossUsdt, feeType, feeValue);
      const orderSideSplit = computeSideFees(orderFeeTotal, feeMode);

      const computedTotal =
        orderSide === 'buy'
          ? Number((grossUsdt + orderSideSplit.buyerFee).toFixed(4))
          : Number(Math.max(grossUsdt - orderSideSplit.sellerFee, 0).toFixed(4));

      await insertWithFallback('orders', {
        id: generateUuid(),
        user_id: session.user.id,
        creator_id: session.user.id,
        creator_name: fullKycName,
        creator_full_name: fullKycName,
        kyc_full_name: fullKycName,
        buyer_id: orderSide === 'buy' ? session.user.id : null,
        buyer_name: orderSide === 'buy' ? fullKycName : null,
        seller_id: orderSide === 'sell' ? session.user.id : null,
        seller_name: orderSide === 'sell' ? fullKycName : null,
        type: orderSide,
        side: orderSide,
        pair: selectedPair,
        price_per_coin: price,
        price: price,
        coin_quantity: qty,
        coin_amount: qty,
        filled_quantity: 0,
        total_usdt: computedTotal,
        receiving_wallet: orderSide === 'buy' ? receivingWallet.trim() : '',
        status: 'OPEN',
      });

      setPricePerCoin('');
      setCoinQuantity('');
      setReceivingWallet('');
      triggerAlert(
        'success',
        'Order Posted',
        `${orderSide === 'buy' ? 'Buy' : 'Sell'} order posted for ${selectedPair} under ${fullKycName}.`
      );
      await loadExchangeData({ notifyOnChange: false });
    } catch (err) {
      triggerAlert('error', 'Order Failed', err?.message || 'Failed to post order.');
    } finally {
      setSubmittingOrder(false);
    }
  }

  function openTakeOrderModal(ord) {
    if (!session?.user?.id) {
      triggerAlert('error', 'Sign In Required', 'Please sign in first to take an order.');
      return;
    }

    if (isTradeSuspended) {
      triggerAlert(
        'error',
        'Trading Suspended',
        isDisputeSuspended
          ? `Trading suspended after ${currentUserStats.disputes} disputes. Deposits & withdrawals remain open. Submit your Last Appeal in Profile or contact Customer Service.`
          : `Trading is suspended. Remaining: ${formatRemainingTime(
              suspendedUntilMs - Date.now()
            )}. Deposits & withdrawals remain open.`
      );
      return;
    }

    if (!isKycApproved) {
      setShowKycPopup(true);
      triggerAlert(
        'error',
        'KYC Required',
        isKycPending
          ? 'KYC is pending admin approval. Trades unlock once approved.'
          : 'ID verification (Front, Back & Selfie) is required before taking trades.'
      );
      return;
    }

    const maxQty = getOrderQty(ord);
    setSelectedOrderToTake(ord);
    setTakeQuantity(maxQty > 0 ? String(maxQty) : '');
    setStatusBanner(null);
  }

  async function handleConfirmTakeOrder(e) {
    e.preventDefault();
    if (!selectedOrderToTake) return;

    if (isTradeSuspended) {
      triggerAlert(
        'error',
        'Trading Suspended',
        'Trading is suspended. Deposits and withdrawals remain open.'
      );
      return;
    }

    if (!session?.user?.id || !isKycApproved) {
      setShowKycPopup(true);
      triggerAlert(
        'error',
        'KYC Required',
        isKycPending
          ? 'KYC is pending admin approval.'
          : 'Approved KYC (ID front, back & selfie) is required to activate trades.'
      );
      return;
    }

    const availableQty = getOrderQty(selectedOrderToTake);
    const priceVal = getOrderPrice(selectedOrderToTake);
    const requestedQty = parseFloat(takeQuantity);

    if (!requestedQty || requestedQty <= 0 || requestedQty > availableQty) {
      triggerAlert(
        'error',
        'Invalid Quantity',
        `Enter a valid quantity between 0 and ${availableQty}.`
      );
      return;
    }

    const orderSideVal = String(
      selectedOrderToTake.type || selectedOrderToTake.side || 'buy'
    ).toLowerCase();
    const takenUsdt = Number((requestedQty * priceVal).toFixed(4));
    const computedTradeFee = computeTotalTradeFeeUsdt(takenUsdt, feeType, feeValue);
    const computedTradeSideFees = computeSideFees(computedTradeFee, feeMode);
    const takerIsBuyer = orderSideVal === 'sell';
    const requiredBuyerDebit =
      takenUsdt + (takerIsBuyer ? computedTradeSideFees.buyerFee : 0);

    if (!isAdmin && takerIsBuyer && displayAvailableBalance < requiredBuyerDebit) {
      triggerAlert(
        'error',
        'Low Balance',
        `Required amount is ${requiredBuyerDebit.toFixed(
          2
        )} USDT, which exceeds your available balance (${displayAvailableBalance.toFixed(
          2
        )} USDT).`
      );
      return;
    }

    setTakingOrder(true);
    setStatusBanner(null);

    try {
      const remainingQty = Number((availableQty - requestedQty).toFixed(6));
      const isFullFill = remainingQty <= 0.000001;
      const nextStatus = isFullFill ? 'FILLED' : 'OPEN';
      const nextQty = isFullFill ? 0 : remainingQty;
      const nextTotalUsdt = Number((nextQty * priceVal).toFixed(4));

      const creatorId =
        selectedOrderToTake.creator_id ||
        selectedOrderToTake.user_id ||
        selectedOrderToTake.buyer_id ||
        selectedOrderToTake.seller_id ||
        null;

      const creatorProfile = creatorId
        ? usersList.find((u) => u.id === creatorId) ||
          (await fetchUserBalanceRecord(creatorId, null))
        : null;

      const nextBuyerId =
        orderSideVal === 'buy' ? creatorId : session.user.id;
      const nextSellerId =
        orderSideVal === 'sell' ? creatorId : session.user.id;

      const nextBuyerEmail =
        orderSideVal === 'buy' ? creatorProfile?.email || null : session.user.email || null;
      const nextSellerEmail =
        orderSideVal === 'sell' ? creatorProfile?.email || null : session.user.email || null;

      await updateWithFallback('orders', 'id', selectedOrderToTake.id, {
        coin_quantity: nextQty,
        coin_amount: nextQty,
        filled_quantity: Number(
          ((Number(selectedOrderToTake.filled_quantity) || 0) + requestedQty).toFixed(6)
        ),
        total_usdt: nextTotalUsdt,
        status: nextStatus,
        buyer_id: nextBuyerId,
        seller_id: nextSellerId,
      });

      const nowIso = new Date().toISOString();
      const newTradeId = generateUuid();
      seenTradeEventsRef.current.add(
        `${newTradeId}_AWAITING_TRANSFER_FROM_SELLER_false_false`
      );

      await insertWithFallback('trades', {
        id: newTradeId,
        order_id: selectedOrderToTake.id,
        pair: selectedOrderToTake.pair || selectedPair,
        side: orderSideVal,
        buyer_id: nextBuyerId,
        buyer_email: nextBuyerEmail,
        seller_id: nextSellerId,
        seller_email: nextSellerEmail,
        price_per_coin: priceVal,
        quantity: requestedQty,
        total_usdt: takenUsdt,
        fee_usdt: computedTradeFee,
        fee_mode: feeMode,
        seller_sent: false,
        buyer_confirmed: false,
        status: 'AWAITING_TRANSFER_FROM_SELLER',
        created_at: nowIso,
        updated_at: nowIso,
      });

      const counterpartEmail =
        creatorId && creatorId !== session.user.id ? creatorProfile?.email : null;
      if (counterpartEmail) {
        await sendEmailNotification(
          counterpartEmail,
          `Your Order Was Picked (${selectedOrderToTake.pair || selectedPair})`,
          `Someone picked ${requestedQty} coins (${takenUsdt.toFixed(
            2
          )} USDT) of your ${selectedOrderToTake.pair || selectedPair} order. Please check Active Trades and complete/confirm within 2 hours.`
        );
      }

      setSelectedOrderToTake(null);
      setTakeQuantity('');
      setActiveTab('active_trades');
      triggerAlert(
        'success',
        'Trade Created & Alert Sent',
        `Trade created for ${requestedQty} ${
          (selectedOrderToTake.pair || selectedPair).split('/')[0]
        }. Counterparty notified to send/confirm within 2 hours.`
      );
      await loadExchangeData({ notifyOnChange: false });
    } catch (err) {
      triggerAlert('error', 'Take Order Failed', err?.message || 'Failed to accept order quantity.');
    } finally {
      setTakingOrder(false);
    }
  }

  async function handleSellerTransferredProof(tr) {
    if (!session?.user?.id || !isKycApproved) return;
    if (tr.seller_id !== session.user.id) return;

    const hashVal = (tradeHashInputs[tr.id] || '').trim();
    const fileVal = tradeProofFiles[tr.id] || null;

    if (!hashVal || !fileVal) {
      triggerAlert(
        'error',
        'Proof Required',
        'Seller must enter Transaction Hash / Reference AND upload Transfer Screenshot before clicking Transferred.'
      );
      return;
    }

    setSubmittingTradeAction(tr.id);
    setStatusBanner(null);

    try {
      const ext = fileVal.name.split('.').pop()?.toLowerCase() || 'png';
      const path = `trade-proofs/${session.user.id}/${tr.id}_${Date.now()}.${ext}`;
      const uploadedUrl = await uploadProofWithFallback(fileVal, path);

      const sentAtIso = new Date().toISOString();
      seenTradeEventsRef.current.add(`${tr.id}_TRANSFERRED_true_false`);

      await updateWithFallback('trades', 'id', tr.id, {
        tx_hash: hashVal,
        proof_url: uploadedUrl,
        seller_sent: true,
        seller_sent_at: sentAtIso,
        status: 'TRANSFERRED',
        updated_at: sentAtIso,
      });

      if (tr.buyer_email) {
        await sendEmailNotification(
          tr.buyer_email,
          `Seller Sent Coins (${tr.pair || 'OTC'}) — Confirm Trade`,
          `Seller submitted transfer proof (Hash: ${hashVal}) for ${Number(
            tr.quantity || 0
          )} coins on ${tr.pair || ''}. Please review and click Confirm & Complete Trade.`
        );
      }

      setTradeProofFiles((prev) => ({ ...prev, [tr.id]: null }));
      triggerAlert(
        'success',
        'Transferred & Buyer Notified',
        'Marked as TRANSFERRED. Buyer has 2h to confirm or raise dispute.'
      );
      await loadExchangeData({ notifyOnChange: false });
    } catch (err) {
      triggerAlert('error', 'Proof Error', err?.message || 'Failed to submit transfer proof.');
    } finally {
      setSubmittingTradeAction(null);
    }
  }

  async function handleBuyerConfirmTrade(tr) {
    if (!session?.user?.id || !isKycApproved) return;
    if (tr.buyer_id !== session.user.id) {
      triggerAlert('error', 'Buyer Only', 'Only the Buyer can confirm and complete this trade.');
      return;
    }

    setSubmittingTradeAction(tr.id);
    setStatusBanner(null);

    try {
      seenTradeEventsRef.current.add(`${tr.id}_COMPLETED_true_true`);
      await finalizeTradeSettlement(tr, 'CONFIRMED');
      triggerAlert(
        'success',
        'Deal Completed',
        'Trade confirmed and completed. Balance and escrow updated immediately.'
      );
      await loadExchangeData({ notifyOnChange: false });
    } catch (err) {
      triggerAlert('error', 'Confirm Failed', err?.message || 'Failed to confirm trade.');
    } finally {
      setSubmittingTradeAction(null);
    }
  }

  async function handleAdminResolveTrade(tradeRow, nextStatus) {
    if (!isAdmin) return;
    const reasonKey = `trade_${tradeRow.id}`;
    const reasonText = (rejectReasonInputs[reasonKey] || '').trim();

    if (nextStatus === 'CANCELLED' && !reasonText) {
      triggerAlert(
        'error',
        'Cancel / Refund Reason Required',
        'Enter why this trade/dispute is being cancelled/refunded.'
      );
      return;
    }

    setUpdatingAdmin(true);
    setStatusBanner(null);

    try {
      const resolvedIso = new Date().toISOString();
      if (nextStatus === 'COMPLETED') {
        await finalizeTradeSettlement(tradeRow, 'CONFIRMED');
        await updateWithFallback('trades', 'id', tradeRow.id, {
          rejection_reason: '',
          updated_at: resolvedIso,
        });
      } else {
        await updateWithFallback('trades', 'id', tradeRow.id, {
          status: nextStatus,
          buyer_confirmed: false,
          rejection_reason: reasonText,
          updated_at: resolvedIso,
        });
        setRejectionReasonsMap((prev) => ({
          ...prev,
          [reasonKey]: reasonText,
        }));
      }

      setRejectReasonInputs((prev) => ({
        ...prev,
        [reasonKey]: '',
      }));

      setAllTradesAdmin((prev) =>
        prev.map((row) =>
          row.id === tradeRow.id
            ? {
                ...row,
                status: nextStatus,
                rejection_reason: nextStatus === 'CANCELLED' ? reasonText : '',
                updated_at: resolvedIso,
              }
            : row
        )
      );

      if (nextStatus === 'CANCELLED') {
        const msg = `Trade ${tradeRow.pair || ''} (${Number(
          tradeRow.quantity || 0
        )} coins) was CANCELLED by Admin. Reason: ${reasonText}`;
        if (tradeRow.buyer_email) {
          await sendEmailNotification(tradeRow.buyer_email, `Trade Cancelled`, msg);
        }
        if (tradeRow.seller_email) {
          await sendEmailNotification(tradeRow.seller_email, `Trade Cancelled`, msg);
        }
      }

      triggerAlert(
        'success',
        `Trade ${nextStatus}`,
        nextStatus === 'CANCELLED'
          ? `Trade cancelled with reason: "${reasonText}" and moved to history.`
          : 'Trade completed and moved to history.'
      );
      await loadExchangeData({ notifyOnChange: false });
    } catch (err) {
      triggerAlert('error', 'Resolve Failed', err?.message || 'Failed to update trade status.');
    } finally {
      setUpdatingAdmin(false);
    }
  }

  async function handleCopyText(textToCopy, label = 'Copied') {
    if (!textToCopy) {
      triggerAlert('error', 'Nothing to Copy', 'No value available to copy.');
      return;
    }
    try {
      await navigator.clipboard.writeText(String(textToCopy));
      triggerAlert('success', label, `${label} copied to clipboard.`);
    } catch {
      triggerAlert('error', 'Copy Failed', 'Could not copy automatically.');
    }
  }

  async function handleSubmitDeposit(e) {
    e.preventDefault();
    if (!session?.user?.id) {
      triggerAlert('error', 'Sign In Required', 'Please sign in before submitting a deposit.');
      return;
    }

    const amount = parseFloat(depositAmount);
    if (!amount || amount <= 0 || !txReference.trim()) {
      triggerAlert(
        'error',
        'Invalid Deposit',
        'Enter a valid USDT amount and transaction reference.'
      );
      return;
    }

    setSubmittingDeposit(true);
    setStatusBanner(null);

    try {
      let proofUrl = null;

      if (receiptFile) {
        const ext = receiptFile.name.split('.').pop()?.toLowerCase() || 'png';
        const filePath = `${session.user.id}/${Date.now()}.${ext}`;
        proofUrl = await uploadProofWithFallback(receiptFile, filePath);
      }

      const computedUserName =
        kycRecord?.full_name ||
        profileNameInput.trim() ||
        session.user.user_metadata?.full_name ||
        (session.user.email ? session.user.email.split('@')[0] : 'User');

      const refVal = txReference.trim();

      await insertWithFallback('deposits', {
        id: generateUuid(),
        user_id: session.user.id,
        user_email: session.user.email,
        user_name: computedUserName,
        amount: amount,
        amount_usdt: amount,
        hash_id: refVal,
        tx_reference: refVal,
        wallet_address: DEPOSIT_ADDRESS,
        proof_url: proofUrl,
        status: 'PENDING',
        rejection_reason: '',
        created_at: new Date().toISOString(),
      });

      await sendEmailNotification(
        ADMIN_EMAIL,
        `New Deposit Request: ${amount.toFixed(2)} USDT`,
        `${computedUserName} (${session.user.email || ''}) submitted ${amount.toFixed(
          2
        )} USDT deposit (Ref: ${refVal}).`
      );

      setDepositAmount('');
      setTxReference('');
      setReceiptFile(null);
      triggerAlert('success', 'Deposit Submitted', 'Deposit submitted for review.');
      await loadExchangeData({ notifyOnChange: false });
    } catch (err) {
      triggerAlert('error', 'Deposit Error', err?.message || 'Failed to submit deposit.');
    } finally {
      setSubmittingDeposit(false);
    }
  }

  async function handleAdminDepositAction(dep, nextStatus) {
    if (!isAdmin) return;
    const normalizedNext = String(nextStatus || '').toUpperCase();
    const effectiveCurrent = String(
      depositStatusOverrides[dep.id] || dep.status || 'PENDING'
    ).toUpperCase();
    if (effectiveCurrent === normalizedNext) return;

    const reasonKey = `dep_${dep.id}`;
    const reasonText = (rejectReasonInputs[reasonKey] || '').trim();

    if (normalizedNext === 'REJECTED' && !reasonText) {
      triggerAlert(
        'error',
        'Rejection Reason Required',
        'Enter why this deposit is being rejected (for example: Not received or Different quantity received).'
      );
      return;
    }

    setUpdatingAdmin(true);
    setStatusBanner(null);

    try {
      const updatedDepRow = await updateWithFallback('deposits', 'id', dep.id, {
        status: normalizedNext,
        rejection_reason: normalizedNext === 'REJECTED' ? reasonText : '',
      });

      if (!updatedDepRow) {
        throw new Error(
          'Deposit update was blocked in Supabase. Check UPDATE policy on public.deposits.'
        );
      }

      const finalStatus = String(updatedDepRow.status || normalizedNext).toUpperCase();
      const depositAmt = getDepositAmount(dep);

      if (finalStatus === 'REJECTED') {
        setRejectionReasonsMap((prev) => ({
          ...prev,
          [reasonKey]: reasonText,
        }));
      }
      setRejectReasonInputs((prev) => ({
        ...prev,
        [reasonKey]: '',
      }));

      setDepositStatusOverrides((prev) => ({
        ...prev,
        [dep.id]: finalStatus,
      }));
      setPendingDeposits((prev) =>
        prev.map((row) =>
          row.id === dep.id
            ? {
                ...updatedDepRow,
                status: finalStatus,
                rejection_reason: finalStatus === 'REJECTED' ? reasonText : '',
              }
            : row
        )
      );

      if (dep.user_email) {
        await sendEmailNotification(
          dep.user_email,
          `Deposit ${finalStatus} (${depositAmt.toFixed(2)} USDT)`,
          finalStatus === 'REJECTED'
            ? `Your deposit of ${depositAmt.toFixed(
                2
              )} USDT was REJECTED. Reason: ${reasonText}. Please submit a new deposit with updated details.`
            : `Your deposit of ${depositAmt.toFixed(2)} USDT is now ${finalStatus}.`
        );
      }

      triggerAlert(
        'success',
        `Deposit ${finalStatus}`,
        finalStatus === 'APPROVED'
          ? `Deposit APPROVED (${depositAmt.toFixed(2)} USDT). Moved to history.`
          : `Deposit REJECTED with reason: "${reasonText}". User can resubmit a new deposit.`
      );
      await loadExchangeData({ notifyOnChange: false });
    } catch (err) {
      triggerAlert('error', 'Deposit Action Failed', err?.message || 'Admin deposit action failed.');
    } finally {
      setUpdatingAdmin(false);
    }
  }

  async function handleAdminSaveBalance(userRow) {
    if (!isAdmin) return;
    const rowKey = userRow.id;
    if (!rowKey) return;

    const rawVal = parseFloat(balanceInputs[rowKey]);
    if (Number.isNaN(rawVal) || rawVal < 0) {
      triggerAlert('error', 'Invalid Balance', 'Enter a valid non-negative balance.');
      return;
    }

    setUpdatingAdmin(true);
    setStatusBanner(null);

    try {
      const balancePayload = {};
      if ('available_balance' in userRow) balancePayload.available_balance = rawVal;
      if ('balance' in userRow) balancePayload.balance = rawVal;
      if ('usdt_balance' in userRow) balancePayload.usdt_balance = rawVal;
      if (Object.keys(balancePayload).length === 0) {
        balancePayload.available_balance = rawVal;
        balancePayload.balance = rawVal;
        balancePayload.usdt_balance = rawVal;
      }

      await updateWithFallback('app_users', 'id', rowKey, balancePayload);

      triggerAlert('success', 'Balance Updated', 'User balance updated.');
      await loadExchangeData({ notifyOnChange: false });
    } catch (err) {
      triggerAlert('error', 'Balance Error', err?.message || 'Failed to update balance.');
    } finally {
      setUpdatingAdmin(false);
    }
  }

  function renderModerationUserRow(uid, fallbackEmail = '') {
    if (!uid) return null;
    const foundUser = usersList.find((u) => u.id === uid) || {
      id: uid,
      name: kycNameByUserId[uid] || userNameById[uid] || uid,
      email: fallbackEmail,
    };
    const uStats = getUserCompletionStats(uid);
    const timedRemainingMs = liftedUserIds[uid]
      ? 0
      : Math.max(0, parseTimestampMs(foundUser.suspended_until) - nowMs);
    const isUserSuspended =
      !liftedUserIds[uid] &&
      (Boolean(foundUser.is_suspended) ||
        Boolean(foundUser.suspended_by_disputes) ||
        timedRemainingMs > 0 ||
        uStats.disputes >= MAX_DISPUTES_BEFORE_SUSPEND);

    return (
      <div key={`mod_${uid}`} style={styles.adminItemCard}>
        <div>
          <strong>
            {kycNameByUserId[uid] || foundUser.name || foundUser.email || uid} ·
            Warnings/Disputes:{' '}
            <span style={{ color: '#fda4af' }}>
              {uStats.disputes}/{MAX_DISPUTES_BEFORE_SUSPEND}
            </span>{' '}
            · Trading Status:{' '}
            <span style={{ color: isUserSuspended ? '#fb7185' : '#4ade80' }}>
              {isUserSuspended
                ? timedRemainingMs > 0
                  ? `TRADING SUSPENDED (${formatRemainingTime(timedRemainingMs)})`
                  : 'TRADING SUSPENDED'
                : 'ACTIVE'}
            </span>
          </strong>
          <div style={styles.mutedText}>
            Appeal: {foundUser.last_appeal_message || 'No appeal message submitted yet'}
          </div>
        </div>
        <div style={styles.orderActions}>
          <button
            type="button"
            disabled={updatingAdmin || uStats.disputes <= 0}
            onClick={() => handleAdminAdjustWarnings(foundUser, 'MINUS_ONE')}
            style={styles.secondaryBtn}
          >
            -1 Warning
          </button>
          <button
            type="button"
            disabled={updatingAdmin || uStats.disputes <= 0}
            onClick={() => handleAdminAdjustWarnings(foundUser, 'RESET_ZERO')}
            style={styles.takeBtn}
          >
            Reset Warnings (0)
          </button>
          <button
            type="button"
            disabled={updatingAdmin}
            onClick={() => handleAdminReinstateUser(foundUser)}
            style={styles.approveBtn}
          >
            Lift Suspension
          </button>
        </div>
      </div>
    );
  }

  const baseCoin = selectedPair.split('/')[0] || 'COIN';
  const selectedPairNorm = normalizePair(selectedPair);
  const visibleOpenOrders = orders.filter(
    (ord) =>
      String(ord.status || 'OPEN').trim().toUpperCase() === 'OPEN' &&
      getOrderQty(ord) > 0 &&
      normalizePair(ord.pair) === selectedPairNorm
  );

  const feeSummaryLabel =
    feeType === 'PERCENTAGE'
      ? `${feeValue.toFixed(2)}% of trade`
      : `${feeValue.toFixed(4)} USDT fixed`;

  const rejectedDepositReason = latestRejectedDeposit
    ? getItemRejectionReason(latestRejectedDeposit, `dep_${latestRejectedDeposit.id}`)
    : '';

  const rejectedWithdrawalReason = latestRejectedWithdrawal
    ? getItemRejectionReason(latestRejectedWithdrawal, `wd_${latestRejectedWithdrawal.id}`)
    : '';

  return (
    <div style={styles.page}>
      {popupAlert && (
        <div
          style={{
            ...styles.toastPopup,
            ...(popupAlert.type === 'error' ? styles.toastError : styles.toastSuccess),
          }}
        >
          <div style={styles.toastHeader}>
            <strong style={{ fontSize: '14px' }}>{popupAlert.title}</strong>
            <div style={styles.orderActions}>
              <button
                type="button"
                onClick={() => {
                  setPopupAlert(null);
                  setActiveTab('active_trades');
                }}
                style={styles.takeBtn}
              >
                Open Trades
              </button>
              <button
                type="button"
                onClick={() => setPopupAlert(null)}
                style={styles.toastCloseBtn}
              >
                ✕
              </button>
            </div>
          </div>
          <div style={{ fontSize: '13px', lineHeight: 1.4 }}>{popupAlert.text}</div>
        </div>
      )}

      {session?.user && showSetPasswordModal && (
        <div style={styles.modalBackdrop}>
          <form onSubmit={handleSaveNewPassword} style={styles.modalCard}>
            <div style={styles.cardHeaderRow}>
              <div>
                <div style={styles.kicker}>ACCOUNT SECURITY</div>
                <h3 style={styles.cardTitle}>Set Your Password</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowSetPasswordModal(false)}
                style={styles.secondaryBtn}
              >
                Later
              </button>
            </div>

            <p style={styles.mutedText}>
              Set a password once. Next time you can log in directly with your email and
              password without waiting for an email link.
            </p>

            <label style={styles.fieldGroup}>
              <span style={styles.fieldLabel}>New Password</span>
              <input
                type="password"
                placeholder="At least 6 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                style={styles.input}
              />
            </label>

            <label style={styles.fieldGroup}>
              <span style={styles.fieldLabel}>Confirm Password</span>
              <input
                type="password"
                placeholder="Re-enter new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                style={styles.input}
              />
            </label>

            <button type="submit" disabled={savingPassword} style={styles.primaryBtn}>
              {savingPassword ? 'Saving password...' : 'Save Password & Continue'}
            </button>
          </form>
        </div>
      )}

      {session?.user && !isAdmin && !showSetPasswordModal && showKycPopup && (
        <div style={styles.modalBackdrop}>
          {isKycPending ? (
            <div style={styles.modalCard}>
              <div style={styles.cardHeaderRow}>
                <div>
                  <div style={styles.kicker}>KYC STATUS</div>
                  <h3 style={styles.cardTitle}>Waiting for Admin Approval</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowKycPopup(false)}
                  style={styles.secondaryBtn}
                >
                  Close
                </button>
              </div>

              <p style={styles.mutedText}>
                Your KYC documents have already been submitted and are currently{' '}
                <strong>PENDING</strong> admin review. You do not need to upload again unless
                rejected.
              </p>

              <div style={styles.summaryBox}>
                <div style={styles.summaryRow}>
                  <span>Applicant</span>
                  <strong>{kycRecord?.full_name || '—'}</strong>
                </div>
                <div style={styles.summaryRow}>
                  <span>ID Number</span>
                  <strong>{kycRecord?.id_number || '—'}</strong>
                </div>
                <div style={styles.summaryRow}>
                  <span>Status</span>
                  <strong>PENDING APPROVAL</strong>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowKycPopup(false)}
                style={styles.primaryBtn}
              >
                OK, Got It
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmitKyc} style={styles.modalCard}>
              <div style={styles.cardHeaderRow}>
                <div>
                  <div style={styles.kicker}>IDENTITY VERIFICATION REQUIRED</div>
                  <h3 style={styles.cardTitle}>
                    {kycStatusUpper === 'REJECTED'
                      ? 'Resubmit KYC Documents'
                      : 'Complete KYC to Activate Trades'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowKycPopup(false)}
                  style={styles.secondaryBtn}
                >
                  Close
                </button>
              </div>

              <p style={styles.mutedText}>
                Upload National ID Card Front, Back, and Selfie. Your trades stay locked until
                Admin approves your KYC.
              </p>

              {kycStatusUpper === 'REJECTED' && (
                <div style={styles.bannerError}>
                  <div>
                    <strong>Previous KYC was REJECTED.</strong> Please review the reason below and
                    submit clear ID & selfie images again.
                  </div>
                  {latestRejectedKycReason && (
                    <div style={{ marginTop: '6px' }}>
                      <strong>Rejection Reason:</strong> {latestRejectedKycReason}
                    </div>
                  )}
                </div>
              )}

              <label style={styles.fieldGroup}>
                <span style={styles.fieldLabel}>Full Name (First & Last Name as on ID Card)</span>
                <input
                  type="text"
                  placeholder="Enter full first and last name"
                  value={kycFullName}
                  onChange={(e) => setKycFullName(e.target.value)}
                  style={styles.input}
                />
              </label>

              <label style={styles.fieldGroup}>
                <span style={styles.fieldLabel}>National ID Card Number</span>
                <input
                  type="text"
                  placeholder="Enter ID card number"
                  value={kycIdNumber}
                  onChange={(e) => setKycIdNumber(e.target.value)}
                  style={styles.input}
                />
              </label>

              <label style={styles.fieldGroup}>
                <span style={styles.fieldLabel}>National ID Card — Front Photo</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setFrontIdFile(e.target.files?.[0] || null)}
                  style={styles.input}
                />
              </label>

              <label style={styles.fieldGroup}>
                <span style={styles.fieldLabel}>National ID Card — Back Photo</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setBackIdFile(e.target.files?.[0] || null)}
                  style={styles.input}
                />
              </label>

              <label style={styles.fieldGroup}>
                <span style={styles.fieldLabel}>Live Selfie Photo</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="user"
                  onChange={(e) => setSelfieFile(e.target.files?.[0] || null)}
                  style={styles.input}
                />
              </label>

              <button type="submit" disabled={submittingKyc} style={styles.primaryBtn}>
                {submittingKyc ? 'Uploading KYC documents...' : 'Submit KYC for Approval'}
              </button>
            </form>
          )}
        </div>
      )}

      <div style={styles.container}>
        <div style={styles.authBar}>
          {session?.user ? (
            <>
              <span style={styles.authEmail}>
                {profileNameInput || session.user.email} ({session.user.email}){' '}
                · Completion: <strong>{currentUserStats.rate}%</strong> · Warnings/Disputes:{' '}
                <strong>
                  {currentUserStats.disputes}/{MAX_DISPUTES_BEFORE_SUSPEND}
                </strong>{' '}
                {isAdmin ? '· ADMIN' : ''}
              </span>
              <div style={styles.orderActions}>
                <button
                  type="button"
                  onClick={() => setShowSupportBox((prev) => !prev)}
                  style={styles.secondaryBtn}
                >
                  Customer Service
                </button>
                <button
                  type="button"
                  onClick={() => setShowSetPasswordModal(true)}
                  style={styles.secondaryBtn}
                >
                  Change Password
                </button>
                {!isAdmin && (
                  <button
                    type="button"
                    onClick={() => setShowKycPopup(true)}
                    style={styles.secondaryBtn}
                  >
                    KYC: {kycStatusUpper || 'REQUIRED'}
                  </button>
                )}
                <a
                  href={APK_DOWNLOAD_HREF}
                  download={APK_DOWNLOAD_FILENAME}
                  style={styles.downloadAppBtn}
                >
                  Download App (APK)
                </a>
                <button type="button" onClick={handleSignOut} style={styles.secondaryBtn}>
                  Sign Out
                </button>
              </div>
            </>
          ) : (
            <div style={styles.authStack}>
              <div style={styles.authModeRow}>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('password');
                    setAuthMessage('');
                  }}
                  style={{
                    ...styles.modePill,
                    ...(authMode === 'password' ? styles.modePillActive : {}),
                  }}
                >
                  Email + Password
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('email_link');
                    setAuthMessage('');
                  }}
                  style={{
                    ...styles.modePill,
                    ...(authMode === 'email_link' ? styles.modePillActive : {}),
                  }}
                >
                  Email Link Signup
                </button>
                <button
                  type="button"
                  onClick={() => setShowSupportBox((prev) => !prev)}
                  style={styles.modePill}
                >
                  Customer Service
                </button>
                <a
                  href={APK_DOWNLOAD_HREF}
                  download={APK_DOWNLOAD_FILENAME}
                  style={styles.downloadAppBtn}
                >
                  Download App (APK)
                </a>
              </div>

              {authMode === 'password' ? (
                <form onSubmit={handlePasswordSignIn} style={styles.authForm}>
                  <input
                    type="email"
                    placeholder="Email address"
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    style={styles.inputCompact}
                  />
                  <input
                    type="password"
                    placeholder="Password"
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    style={styles.inputCompact}
                  />
                  <button type="submit" disabled={authBusy} style={styles.primaryBtnCompact}>
                    {authBusy ? 'Signing in...' : 'Log In'}
                  </button>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={handlePasswordSignUp}
                    style={styles.secondaryBtn}
                  >
                    Create Account
                  </button>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={handleForgotPassword}
                    style={styles.secondaryBtn}
                  >
                    Forgot Password
                  </button>
                </form>
              ) : (
                <form onSubmit={handleEmailOtpSignUp} style={styles.authForm}>
                  <input
                    type="email"
                    placeholder="Enter email for first-time signup link"
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    style={styles.inputCompact}
                  />
                  <button type="submit" disabled={authBusy} style={styles.primaryBtnCompact}>
                    {authBusy ? 'Sending...' : 'Send Signup Link'}
                  </button>
                </form>
              )}

              {authMessage && <span style={styles.helperText}>{authMessage}</span>}
            </div>
          )}
        </div>

        {showSupportBox && (
          <div style={styles.takeOrderCard}>
            <div style={styles.cardHeaderRow}>
              <div>
                <div style={styles.kicker}>DIRECT SUPPORT / HELP DESK</div>
                <h3 style={styles.cardTitle}>{supportLabel}</h3>
                <p style={styles.mutedText}>
                  Click below to contact Admin on Telegram, WhatsApp, or Discord for disputes,
                  suspensions, or account help.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSupportBox(false)}
                style={styles.secondaryBtn}
              >
                Close
              </button>
            </div>
            <div style={styles.hashRow}>
              <span style={styles.monoText}>{supportLink}</span>
              <div style={styles.orderActions}>
                <a
                  href={supportLink}
                  target="_blank"
                  rel="noreferrer"
                  style={styles.approveLinkBtn}
                >
                  Chat with Customer Service →
                </a>
                <button
                  type="button"
                  onClick={() => handleCopyText(supportLink, 'Support Link')}
                  style={styles.secondaryBtn}
                >
                  Copy Link
                </button>
              </div>
            </div>
          </div>
        )}

        {isTradeSuspended && (
          <div style={styles.bannerError}>
            {isDisputeSuspended ? (
              <div style={styles.hashRow}>
                <div>
                  <strong>
                    Trading Suspended ({currentUserStats.disputes} Warnings/Disputes):
                  </strong>{' '}
                  Only trades are suspended — Deposits & Withdrawals remain open. Submit your{' '}
                  <strong>Last Appeal</strong> in Profile or contact <strong>Customer Service</strong>.
                </div>
                <button
                  type="button"
                  onClick={() => setShowSupportBox(true)}
                  style={styles.takeBtn}
                >
                  Customer Service
                </button>
              </div>
            ) : (
              <div>
                <strong>Trading Suspended:</strong> Remaining time:{' '}
                <strong>{formatRemainingTime(suspendedUntilMs - nowMs)}</strong>. Deposits &
                Withdrawals remain open.
              </div>
            )}
          </div>
        )}

        {session?.user && !isKycApproved && (
          <div style={styles.kycLockBanner}>
            <div>
              {isKycPending ? (
                <>
                  <strong>Waiting for Admin Approval (KYC PENDING):</strong> Documents submitted.
                  Trading unlocks after Admin approval.
                </>
              ) : (
                <>
                  <strong>Trades Locked — KYC {kycStatusUpper || 'REQUIRED'}:</strong>{' '}
                  {kycStatusUpper === 'REJECTED' && latestRejectedKycReason
                    ? `Rejected Reason: ${latestRejectedKycReason}. `
                    : ''}
                  Upload National ID Front, Back, and Selfie to activate trading.
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowKycPopup(true)}
              style={styles.takeBtn}
            >
              {isKycPending
                ? 'View Status'
                : kycStatusUpper === 'REJECTED'
                ? 'Resubmit KYC'
                : 'Open KYC Popup'}
            </button>
          </div>
        )}

        <header style={styles.headerCard}>
          <div style={styles.brandRow}>
            {profileAvatarUrl ? (
              <img
                src={profileAvatarUrl}
                alt="Profile"
                style={styles.avatarImg}
              />
            ) : (
              <div style={styles.logoBadge}>OTC</div>
            )}
            <div>
              <h1 style={styles.title}>OTC trading platform</h1>
              <div style={styles.subtitleRow}>
                <span style={styles.subtitle}>Over-the-counter desk</span>
                <span style={styles.statusDot}>● Supabase Connected</span>
              </div>
            </div>
          </div>

          <div style={styles.balanceBox}>
            <div style={styles.balanceLabel}>AVAILABLE BALANCE</div>
            <div style={styles.balanceValue}>{displayAvailableBalance.toFixed(2)} USDT</div>
            {escrowHoldUsdt > 0 && (
              <div style={styles.escrowNote}>
                Escrow Hold: {escrowHoldUsdt.toFixed(2)} USDT
              </div>
            )}
          </div>
        </header>

        <nav
          style={{
            ...styles.tabs,
            gridTemplateColumns: isAdmin ? 'repeat(5, 1fr)' : 'repeat(4, 1fr)',
          }}
        >
          <button
            type="button"
            onClick={() => setActiveTab('order_book')}
            style={{
              ...styles.tabBtn,
              ...(activeTab === 'order_book' ? styles.tabActive : {}),
            }}
          >
            Order book
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('active_trades')}
            style={{
              ...styles.tabBtn,
              ...(activeTab === 'active_trades' ? styles.tabActive : {}),
            }}
          >
            Active trades
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('deposits')}
            style={{
              ...styles.tabBtn,
              ...(activeTab === 'deposits' ? styles.tabActive : {}),
            }}
          >
            Deposits
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            style={{
              ...styles.tabBtn,
              ...(activeTab === 'profile' ? styles.tabActive : {}),
            }}
          >
            Profile
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab('admin')}
              style={{
                ...styles.tabBtn,
                ...(activeTab === 'admin' ? styles.tabActive : {}),
              }}
            >
              Admin
            </button>
          )}
        </nav>

        {statusBanner && (
          <div
            style={{
              ...styles.banner,
              ...(statusBanner.type === 'error' ? styles.bannerError : styles.bannerSuccess),
            }}
          >
            {statusBanner.text}
          </div>
        )}

        {activeTab === 'order_book' && (
          <section style={styles.sectionStack}>
            <div style={styles.card}>
              <div style={styles.cardHeaderRow}>
                <div>
                  <div style={styles.kicker}>MARKETPLACE</div>
                  <h2 style={styles.sectionTitle}>Find your next trade</h2>
                  <p style={styles.mutedText}>
                    Select any pair to trade full or partial quantity across all pairs.
                  </p>
                </div>
                <div style={styles.statBox}>
                  <div style={styles.kicker}>OPEN ORDERS</div>
                  <div style={styles.statNumber}>
                    {String(visibleOpenOrders.length).padStart(2, '0')}
                  </div>
                </div>
              </div>

              <div style={styles.pairRow}>
                {pairs.map((pair) => {
                  const pCount = allPairsOrdersCount[pair] ?? 0;
                  const isSelected = normalizePair(selectedPair) === normalizePair(pair);
                  return (
                    <button
                      key={pair}
                      type="button"
                      onClick={() => {
                        loadSeqRef.current += 1;
                        selectedPairRef.current = pair;
                        setSelectedPair(pair);
                        setSelectedOrderToTake(null);
                        setOrders((prev) =>
                          prev.filter((o) => normalizePair(o.pair) === normalizePair(pair))
                        );
                      }}
                      style={{
                        ...styles.pairChip,
                        ...(isSelected ? styles.pairChipActive : {}),
                      }}
                    >
                      {pair} {pCount > 0 ? `(${pCount})` : ''}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={styles.card}>
              <div style={styles.cardHeaderRow}>
                <div>
                  <div style={styles.kicker}>LOADED FROM SUPABASE</div>
                  <h3 style={styles.cardTitle}>Open orders ({selectedPair})</h3>
                </div>
                <span style={styles.badge}>{visibleOpenOrders.length} open</span>
              </div>

              {loadingData ? (
                <p style={styles.mutedText}>Loading orders...</p>
              ) : visibleOpenOrders.length === 0 ? (
                <div style={styles.emptyState}>
                  <div>—</div>
                  <div style={styles.emptyTitle}>No open orders yet</div>
                  <div style={styles.mutedText}>
                    Place a buy or sell order in {selectedPair} below to see it appear here.
                  </div>
                </div>
              ) : (
                <div style={styles.listStack}>
                  {visibleOpenOrders.map((ord) => {
                    const sideLabel = String(ord.type || ord.side || 'buy').toUpperCase();
                    const priceVal = getOrderPrice(ord);
                    const qtyVal = getOrderQty(ord);
                    const creatorId =
                      ord.creator_id || ord.user_id || ord.buyer_id || ord.seller_id || '';
                    const traderFullName = getOrderCreatorFullName(ord);
                    const traderStats = getUserCompletionStats(creatorId);
                    const isOwnOrder =
                      session?.user?.id &&
                      (ord.user_id === session.user.id || ord.creator_id === session.user.id);

                    return (
                      <div key={ord.id} style={styles.orderRowCard}>
                        <div>
                          <strong>
                            {sideLabel} · {ord.pair || selectedPair}
                          </strong>
                          <div style={styles.helperText}>
                            {sideLabel === 'SELL' ? 'Seller' : 'Buyer'}:{' '}
                            <strong style={{ color: '#5eead4' }}>{traderFullName}</strong> ·
                            Completion: <strong style={{ color: '#4ade80' }}>{traderStats.rate}%</strong>
                          </div>
                          <div style={styles.mutedText}>
                            Price: {priceVal.toFixed(4)} USDT · Available Qty: <strong>{qtyVal}</strong>
                          </div>
                        </div>
                        <div style={styles.orderActions}>
                          <span style={styles.statusPill}>{ord.status || 'OPEN'}</span>
                          {isOwnOrder ? (
                            <button
                              type="button"
                              disabled={cancellingOrderId === ord.id}
                              onClick={() => handleCancelOwnOpenOrder(ord)}
                              style={styles.rejectBtn}
                            >
                              {cancellingOrderId === ord.id ? 'Cancelling...' : 'Cancel'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openTakeOrderModal(ord)}
                              style={styles.takeBtn}
                            >
                              {sideLabel === 'BUY' ? 'Sell / Take' : 'Buy / Take'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {selectedOrderToTake && (
              <form
                ref={takeOrderBoxRef}
                onSubmit={handleConfirmTakeOrder}
                style={styles.takeOrderCard}
              >
                <div style={styles.cardHeaderRow}>
                  <div>
                    <div style={styles.kicker}>PARTIAL OR FULL FILL · 2H WINDOW</div>
                    <h3 style={styles.cardTitle}>
                      {String(
                        selectedOrderToTake.type || selectedOrderToTake.side || 'BUY'
                      ).toUpperCase()}{' '}
                      Order · {selectedOrderToTake.pair || selectedPair}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedOrderToTake(null)}
                    style={styles.secondaryBtn}
                  >
                    Close
                  </button>
                </div>

                <div style={styles.mutedText}>
                  Trader: <strong>{getOrderCreatorFullName(selectedOrderToTake)}</strong> · Completion:{' '}
                  <strong>
                    {
                      getUserCompletionStats(
                        selectedOrderToTake.creator_id || selectedOrderToTake.user_id
                      ).rate
                    }
                    %
                  </strong>{' '}
                  · Available: <strong>{getOrderQty(selectedOrderToTake)}</strong> · Rate:{' '}
                  <strong>{getOrderPrice(selectedOrderToTake).toFixed(4)} USDT</strong>
                </div>

                <label style={styles.fieldGroup}>
                  <span style={styles.fieldLabel}>
                    Quantity to take (Max: {getOrderQty(selectedOrderToTake)})
                  </span>
                  <input
                    type="number"
                    step="any"
                    max={getOrderQty(selectedOrderToTake)}
                    placeholder="Enter partial or full quantity"
                    value={takeQuantity}
                    onChange={(e) => setTakeQuantity(e.target.value)}
                    style={styles.input}
                  />
                </label>

                <div style={styles.pairRow}>
                  {[0.25, 0.5, 1].map((fraction) => {
                    const maxQ = getOrderQty(selectedOrderToTake);
                    const preset = Number((maxQ * fraction).toFixed(4));
                    return (
                      <button
                        key={fraction}
                        type="button"
                        onClick={() => setTakeQuantity(String(preset))}
                        style={styles.pairChip}
                      >
                        {fraction === 1 ? 'Full (100%)' : `${fraction * 100}% (${preset})`}
                      </button>
                    );
                  })}
                </div>

                <div style={styles.summaryBox}>
                  <div style={styles.summaryRow}>
                    <span>Selected trade total</span>
                    <strong>{takeOrderTotalUsdt.toFixed(4)} USDT</strong>
                  </div>
                  <div style={styles.summaryRow}>
                    <span>Estimated trade fee ({feeSummaryLabel})</span>
                    <strong>
                      {computeTotalTradeFeeUsdt(
                        takeOrderTotalUsdt,
                        feeType,
                        feeValue
                      ).toFixed(4)}{' '}
                      USDT
                    </strong>
                  </div>
                </div>

                <button type="submit" disabled={takingOrder} style={styles.primaryBtn}>
                  {takingOrder ? 'Processing trade...' : 'Confirm & Take Order →'}
                </button>
              </form>
            )}

            <form onSubmit={handlePostOrder} style={styles.card}>
              <div style={styles.cardHeaderRow}>
                <div>
                  <div style={styles.kicker}>CREATE LISTING</div>
                  <h3 style={styles.cardTitle}>Place an order ({selectedPair})</h3>
                </div>
                <div style={styles.sideSwitch}>
                  <button
                    type="button"
                    onClick={() => setOrderSide('buy')}
                    style={{
                      ...styles.sideBtn,
                      ...(orderSide === 'buy' ? styles.buyActive : {}),
                    }}
                  >
                    Buy {baseCoin}
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrderSide('sell')}
                    style={{
                      ...styles.sideBtn,
                      ...(orderSide === 'sell' ? styles.sellActive : {}),
                    }}
                  >
                    Sell {baseCoin}
                  </button>
                </div>
              </div>

              <div style={styles.twoCol}>
                <label style={styles.fieldGroup}>
                  <span style={styles.fieldLabel}>Price per coin</span>
                  <input
                    type="number"
                    step="any"
                    placeholder="0.00"
                    value={pricePerCoin}
                    onChange={(e) => setPricePerCoin(e.target.value)}
                    style={styles.input}
                  />
                  <span style={styles.helperText}>USDT</span>
                </label>

                <label style={styles.fieldGroup}>
                  <span style={styles.fieldLabel}>Coin quantity ({baseCoin})</span>
                  <input
                    type="number"
                    step="any"
                    placeholder="0.00"
                    value={coinQuantity}
                    onChange={(e) => setCoinQuantity(e.target.value)}
                    style={styles.input}
                  />
                </label>
              </div>

              {orderSide === 'buy' && (
                <label style={styles.fieldGroup}>
                  <span style={styles.fieldLabel}>Receiving coin wallet</span>
                  <input
                    type="text"
                    placeholder="Enter receiving coin wallet address"
                    value={receivingWallet}
                    onChange={(e) => setReceivingWallet(e.target.value)}
                    style={styles.input}
                  />
                  <span style={styles.helperText}>
                    Verify recipient coin wallet address before posting.
                  </span>
                </label>
              )}

              <div style={styles.summaryBox}>
                <div style={styles.summaryRow}>
                  <span>Trade total</span>
                  <strong>{tradeTotal.toFixed(2)} USDT</strong>
                </div>
                <div style={styles.summaryRow}>
                  <span>
                    {orderSide === 'buy' ? 'Buyer' : 'Seller'} fee ({feeMode} · {feeSummaryLabel})
                  </span>
                  <strong>{displayedSideFee.toFixed(4)} USDT</strong>
                </div>
                <div style={styles.helperText}>
                  Total fee: {estimatedTotalFeeUsdt.toFixed(4)} USDT · Buyer fee:{' '}
                  {sideFees.buyerFee.toFixed(4)} USDT · Seller fee: {sideFees.sellerFee.toFixed(4)}{' '}
                  USDT
                </div>
              </div>

              <button
                type="submit"
                disabled={submittingOrder}
                style={{
                  ...styles.primaryBtn,
                  ...(orderSide === 'sell' ? styles.sellSubmitBtn : {}),
                }}
              >
                {submittingOrder
                  ? 'Posting order...'
                  : orderSide === 'buy'
                  ? `Place buy order (${baseCoin}) →`
                  : `Place sell order (${baseCoin}) →`}
              </button>
            </form>
          </section>
        )}

        {activeTab === 'active_trades' && (
          <section style={styles.sectionStack}>
            <div style={styles.card}>
              <div style={styles.kicker}>TRADE ACTIVITY & 2-HOUR SETTLEMENT</div>
              <h2 style={styles.sectionTitle}>Active trades</h2>
              <p style={styles.mutedText}>
                Once an order is picked, trade cancellation is locked for both parties. Only the
                buyer can raise a dispute with reasons, and seller can submit response & tx hash.
              </p>
            </div>

            {!session?.user ? (
              <div style={styles.card}>
                <p style={styles.mutedText}>Sign in to view your trades.</p>
              </div>
            ) : !isKycApproved ? (
              <div style={styles.card}>
                <p style={styles.mutedText}>
                  {isKycPending
                    ? 'Your KYC is PENDING admin approval. Trades unlock once Admin approves.'
                    : 'Your trades are locked until your National ID (Front, Back & Selfie) is approved by Admin.'}
                </p>
                <button
                  type="button"
                  onClick={() => setShowKycPopup(true)}
                  style={styles.takeBtn}
                >
                  {isKycPending ? 'View Pending Status' : 'Open KYC Popup'}
                </button>
              </div>
            ) : loadingData ? (
              <div style={styles.card}>
                <p style={styles.mutedText}>Loading trades...</p>
              </div>
            ) : matchedTradeItems.length === 0 && orderListingItems.length === 0 ? (
              <div style={styles.card}>
                <p style={styles.mutedText}>No trades found for your account yet.</p>
              </div>
            ) : (
              <>
                {matchedTradeItems.map((tr) => {
                  const isBuyer = Boolean(tr.buyer_id && tr.buyer_id === session.user.id);
                  const isSeller = Boolean(
                    !isBuyer && tr.seller_id && tr.seller_id === session.user.id
                  );
                  const stUpper = String(tr.status || 'AWAITING_TRANSFER_FROM_SELLER').toUpperCase();
                  const isDisputed = stUpper === 'DISPUTED';
                  const isCancelled = stUpper === 'CANCELLED';
                  const isCompleted =
                    stUpper === 'COMPLETED' ||
                    stUpper === 'AUTO_COMPLETED' ||
                    Boolean(tr.buyer_confirmed);
                  const isAlreadyTransferred =
                    Boolean(tr.seller_sent) ||
                    stUpper === 'TRANSFERRED' ||
                    stUpper === 'SENT_AWAITING_BUYER';

                  const displayStatusLabel =
                    isCompleted || isDisputed || isCancelled
                      ? stUpper
                      : isAlreadyTransferred
                      ? 'TRANSFERRED'
                      : 'AWAITING TRANSFER FROM SELLER';

                  const deadlineMs = getTradeDeadlineMs(tr);
                  const remainingMs = Math.max(0, deadlineMs - nowMs);
                  const countdownStr = formatRemainingTime(remainingMs);
                  const cancelReason = isCancelled
                    ? getItemRejectionReason(tr, `trade_${tr.id}`)
                    : '';

                  return (
                    <div key={`trade_${tr.id}`} style={styles.takeOrderCard}>
                      <div style={styles.cardHeaderRow}>
                        <div>
                          <div style={styles.kicker}>
                            MATCHED TRADE ·{' '}
                            {isSeller ? 'YOU ARE SELLER' : isBuyer ? 'YOU ARE BUYER' : 'PARTICIPANT'}
                          </div>
                          <h3 style={styles.cardTitle}>
                            {tr.pair || selectedPair} · {Number(tr.quantity || 0)} coins
                          </h3>
                        </div>
                        <span
                          style={{
                            ...styles.statusPill,
                            ...(isDisputed || isCancelled ? styles.disputeBadge : {}),
                          }}
                        >
                          {displayStatusLabel}
                        </span>
                      </div>

                      {isCancelled && (
                        <div style={styles.bannerError}>
                          <strong>Trade Cancelled / Rejected:</strong>{' '}
                          {cancelReason || 'Cancelled by Admin.'}
                        </div>
                      )}

                      {!isCompleted && !isDisputed && !isCancelled && (
                        <div style={styles.timerBox}>
                          <span>
                            {isAlreadyTransferred
                              ? 'Buyer confirmation / auto-confirm countdown (2h):'
                              : 'Order settlement time remaining (2h):'}
                          </span>
                          <strong style={styles.timerValue}>{countdownStr}</strong>
                        </div>
                      )}

                      <div style={styles.twoCol}>
                        <div>
                          <div style={styles.kicker}>TRADE QUANTITY</div>
                          <strong>{Number(tr.quantity || 0)}</strong>
                        </div>
                        <div>
                          <div style={styles.kicker}>TRADE AMOUNT (ESCROW)</div>
                          <strong>{Number(tr.total_usdt || 0).toFixed(4)} USDT</strong>
                        </div>
                      </div>

                      {(tr.tx_hash || tr.proof_url) && (
                        <div style={styles.summaryBox}>
                          <div style={styles.kicker}>SUBMITTED TRANSFER PROOF</div>
                          {tr.tx_hash && (
                            <div style={styles.hashRow}>
                              <div style={styles.monoBox}>{tr.tx_hash}</div>
                              <button
                                type="button"
                                onClick={() => handleCopyText(tr.tx_hash, 'Transaction Hash')}
                                style={styles.secondaryBtn}
                              >
                                Copy Hash
                              </button>
                            </div>
                          )}
                          {tr.proof_url && (
                            <a
                              href={tr.proof_url}
                              target="_blank"
                              rel="noreferrer"
                              style={{ color: '#5eead4', fontSize: '13px', fontWeight: 600 }}
                            >
                              View transfer screenshot →
                            </a>
                          )}
                        </div>
                      )}

                      {tr.dispute_reason && (
                        <div style={styles.bannerError}>
                          <strong>Buyer Dispute Reason:</strong> {tr.dispute_reason}
                        </div>
                      )}

                      {tr.seller_dispute_response && (
                        <div style={styles.summaryBox}>
                          <div style={styles.kicker}>SELLER DISPUTE RESPONSE / DETAILS</div>
                          <div style={{ fontSize: '13px', color: '#e2e8f0' }}>
                            {tr.seller_dispute_response}
                          </div>
                        </div>
                      )}

                      {isDisputed && isSeller && (
                        <div style={styles.formStack}>
                          <div style={styles.kicker}>
                            SELLER DISPUTE DETAILS (REQUIRED FOR ADMIN REVIEW)
                          </div>
                          <label style={styles.fieldGroup}>
                            <span style={styles.fieldLabel}>
                              Your Explanation / Details on Dispute
                            </span>
                            <textarea
                              rows={2}
                              placeholder="Explain your transfer details, timing, or proof..."
                              value={sellerDisputeReplyInputs[tr.id] ?? ''}
                              onChange={(e) =>
                                setSellerDisputeReplyInputs((prev) => ({
                                  ...prev,
                                  [tr.id]: e.target.value,
                                }))
                              }
                              style={styles.input}
                            />
                          </label>

                          <label style={styles.fieldGroup}>
                            <span style={styles.fieldLabel}>
                              Transaction Hash (For Blockchain Verification)
                            </span>
                            <input
                              type="text"
                              placeholder="Enter or verify Transaction Hash"
                              value={sellerDisputeHashInputs[tr.id] ?? ''}
                              onChange={(e) =>
                                setSellerDisputeHashInputs((prev) => ({
                                  ...prev,
                                  [tr.id]: e.target.value,
                                }))
                              }
                              style={styles.input}
                            />
                          </label>

                          <button
                            type="button"
                            disabled={submittingTradeAction === tr.id}
                            onClick={() => handleSellerSubmitDisputeDetails(tr)}
                            style={styles.takeBtn}
                          >
                            {submittingTradeAction === tr.id
                              ? 'Saving Details...'
                              : 'Submit Dispute Details & Hash'}
                          </button>
                        </div>
                      )}

                      {!isCompleted && !isDisputed && !isCancelled && isSeller && !isAlreadyTransferred && (
                        <div style={styles.formStack}>
                          <label style={styles.fieldGroup}>
                            <span style={styles.fieldLabel}>Transaction Hash / Reference</span>
                            <input
                              type="text"
                              placeholder="Enter Transaction Hash or transfer reference"
                              value={tradeHashInputs[tr.id] ?? ''}
                              onChange={(e) =>
                                setTradeHashInputs((prev) => ({
                                  ...prev,
                                  [tr.id]: e.target.value,
                                }))
                              }
                              style={styles.input}
                            />
                          </label>

                          <label style={styles.fieldGroup}>
                            <span style={styles.fieldLabel}>Upload Transfer Screenshot</span>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) =>
                                setTradeProofFiles((prev) => ({
                                  ...prev,
                                  [tr.id]: e.target.files?.[0] || null,
                                }))
                              }
                              style={styles.input}
                            />
                          </label>

                          <div style={styles.orderActions}>
                            <button
                              type="button"
                              disabled={submittingTradeAction === tr.id}
                              onClick={() => handleSellerTransferredProof(tr)}
                              style={styles.takeBtn}
                            >
                              {submittingTradeAction === tr.id
                                ? 'Submitting...'
                                : 'Transferred (Submit Hash & Screenshot)'}
                            </button>
                          </div>
                        </div>
                      )}

                      {!isCompleted && !isDisputed && !isCancelled && isSeller && isAlreadyTransferred && (
                        <div style={styles.orderActions}>
                          <span style={styles.mutedText}>
                            Proof submitted & transfer marked. Waiting for buyer confirmation or
                            2-hour auto-confirm.
                          </span>
                        </div>
                      )}

                      {!isCompleted && !isDisputed && !isCancelled && isBuyer && (
                        <div style={styles.orderActions}>
                          {isAlreadyTransferred ? (
                            <button
                              type="button"
                              disabled={submittingTradeAction === tr.id}
                              onClick={() => handleBuyerConfirmTrade(tr)}
                              style={styles.approveBtn}
                            >
                              {submittingTradeAction === tr.id
                                ? 'Confirming...'
                                : 'Confirm & Complete Trade'}
                            </button>
                          ) : (
                            <span style={styles.mutedText}>
                              Awaiting transfer from seller. Confirm button will appear after seller marks
                              Transferred.
                            </span>
                          )}
                        </div>
                      )}

                      {!isCompleted && !isDisputed && !isCancelled && isBuyer && (
                        <div style={styles.formStack}>
                          <label style={styles.fieldGroup}>
                            <span style={styles.fieldLabel}>
                              Dispute Details & Reason (Required to Dispute)
                            </span>
                            <textarea
                              rows={2}
                              placeholder="Enter full reason/details why you are raising this dispute..."
                              value={disputeReasonInputs[tr.id] ?? ''}
                              onChange={(e) =>
                                setDisputeReasonInputs((prev) => ({
                                  ...prev,
                                  [tr.id]: e.target.value,
                                }))
                              }
                              style={styles.input}
                            />
                          </label>
                          <button
                            type="button"
                            disabled={submittingTradeAction === tr.id}
                            onClick={() => handleRaiseDispute(tr)}
                            style={styles.secondaryBtn}
                          >
                            Raise Dispute (With Reason)
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}

                {orderListingItems.map((ord) => {
                  const walletAddr = ord.receiving_wallet || DEPOSIT_ADDRESS;
                  const qtyVal = getOrderQty(ord);
                  return (
                    <div key={`ord_${ord.id}`} style={styles.card}>
                      <div style={styles.cardHeaderRow}>
                        <div>
                          <div style={styles.kicker}>
                            ORDER LISTING · {String(ord.type || ord.side || 'ORDER').toUpperCase()}
                          </div>
                          <h3 style={styles.cardTitle}>{ord.pair || selectedPair}</h3>
                        </div>
                        <span style={styles.statusPill}>{ord.status || 'OPEN'}</span>
                      </div>

                      <div style={styles.twoCol}>
                        <div>
                          <div style={styles.kicker}>TRADE AMOUNT</div>
                          <strong>{Number(ord.total_usdt || 0).toFixed(2)} USDT</strong>
                        </div>
                        <div>
                          <div style={styles.kicker}>REMAINING QUANTITY</div>
                          <strong>{qtyVal.toFixed(4)}</strong>
                        </div>
                      </div>

                      {walletAddr && (
                        <div style={styles.fieldGroup}>
                          <div style={styles.kicker}>RECEIVING WALLET</div>
                          <div style={styles.monoBox}>{walletAddr}</div>
                        </div>
                      )}

                      <div style={styles.addressCard}>
                        <div style={styles.kicker}>BEP20 WALLET ADDRESS</div>
                        <div style={styles.monoText}>{DEPOSIT_ADDRESS}</div>
                        <button
                          type="button"
                          onClick={() => handleCopyText(DEPOSIT_ADDRESS, 'Wallet Address')}
                          style={styles.secondaryBtn}
                        >
                          Copy address
                        </button>
                      </div>
                    </div>
                  );
                })}
              </>
            )}
          </section>
        )}

        {activeTab === 'deposits' && (
          <section style={styles.sectionStack}>
            <div style={styles.card}>
              <div style={styles.cardHeaderRow}>
                <div>
                  <div style={styles.kicker}>DEPOSITS</div>
                  <h2 style={styles.sectionTitle}>Submit deposit</h2>
                  <p style={styles.mutedText}>
                    Send funds only to the displayed address and submit proof. Deposits remain open.
                  </p>
                </div>
                <div style={styles.statBox}>
                  <div style={styles.kicker}>AVAILABLE BALANCE</div>
                  <div style={styles.balanceValue}>{displayAvailableBalance.toFixed(2)}</div>
                </div>
              </div>
            </div>

            {latestRejectedDeposit && (
              <div style={styles.bannerError}>
                <div>
                  <strong>
                    Latest Deposit ({getDepositAmount(latestRejectedDeposit).toFixed(2)} USDT) was
                    REJECTED.
                  </strong>
                </div>
                {rejectedDepositReason && (
                  <div style={{ marginTop: '4px' }}>
                    <strong>Reason:</strong> {rejectedDepositReason}
                  </div>
                )}
                <div style={{ marginTop: '4px', fontSize: '12px' }}>
                  You can submit a new deposit with corrected amount, reference, or receipt below.
                </div>
              </div>
            )}

            <div style={styles.card}>
              <div style={styles.kicker}>DEPOSIT ADDRESS</div>
              <h3 style={styles.cardTitle}>Address display</h3>
              <p style={styles.mutedText}>
                Send USDT to this address and enter your transfer details.
              </p>

              <div style={styles.addressCard}>
                <div style={styles.monoText}>{DEPOSIT_ADDRESS}</div>
                <button
                  type="button"
                  onClick={() => handleCopyText(DEPOSIT_ADDRESS, 'Deposit Address')}
                  style={styles.secondaryBtn}
                >
                  Copy address
                </button>
              </div>

              <form onSubmit={handleSubmitDeposit} style={styles.formStack}>
                <label style={styles.fieldGroup}>
                  <span style={styles.fieldLabel}>Amount</span>
                  <input
                    type="number"
                    step="any"
                    placeholder="0.00"
                    value={depositAmount}
                    onChange={(e) => setDepositAmount(e.target.value)}
                    style={styles.input}
                  />
                  <span style={styles.helperText}>USDT amount</span>
                </label>

                <label style={styles.fieldGroup}>
                  <span style={styles.fieldLabel}>Transaction reference</span>
                  <input
                    type="text"
                    placeholder="Enter transaction hash or reference"
                    value={txReference}
                    onChange={(e) => setTxReference(e.target.value)}
                    style={styles.input}
                  />
                </label>

                <label style={styles.fieldGroup}>
                  <span style={styles.fieldLabel}>Deposit receipt</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                    style={styles.input}
                  />
                  <span style={styles.helperText}>
                    Image only · up to 5 MB · proof URL saved on submit
                  </span>
                </label>

                <button type="submit" disabled={submittingDeposit} style={styles.primaryBtn}>
                  {submittingDeposit ? 'Submitting deposit...' : 'Submit deposit'}
                </button>
              </form>
            </div>
          </section>
        )}

        {activeTab === 'profile' && (
          <section style={styles.sectionStack}>
            {!session?.user ? (
              <div style={styles.card}>
                <p style={styles.mutedText}>Sign in to view and edit your profile or withdraw.</p>
              </div>
            ) : (
              <>
                {isDisputeSuspended && (
                  <form onSubmit={handleSubmitLastAppeal} style={styles.takeOrderCard}>
                    <div style={styles.kicker}>TRADING SUSPENDED · FINAL APPEAL</div>
                    <h3 style={styles.cardTitle}>Submit Last Appeal</h3>
                    <p style={styles.mutedText}>
                      Your trading is currently suspended ({currentUserStats.disputes} warning(s)/dispute(s)).
                      Deposits & withdrawals remain open. Submit your last appeal below or reach out
                      via Customer Service.
                    </p>
                    <label style={styles.fieldGroup}>
                      <span style={styles.fieldLabel}>Appeal Explanation</span>
                      <textarea
                        rows={3}
                        placeholder="Explain your side clearly for your final appeal..."
                        value={appealText}
                        onChange={(e) => setAppealText(e.target.value)}
                        style={styles.input}
                      />
                    </label>
                    {profileRecord?.appeal_status && (
                      <div style={styles.helperText}>
                        Appeal Status: <strong>{profileRecord.appeal_status}</strong>
                      </div>
                    )}
                    <div style={styles.orderActions}>
                      <button type="submit" disabled={submittingAppeal} style={styles.primaryBtn}>
                        {submittingAppeal ? 'Submitting Last Appeal...' : 'Submit Last Appeal'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowSupportBox(true)}
                        style={styles.secondaryBtn}
                      >
                        Contact Customer Service
                      </button>
                    </div>
                  </form>
                )}

                <form onSubmit={handleSaveProfile} style={styles.card}>
                  <div style={styles.cardHeaderRow}>
                    <div style={styles.brandRow}>
                      {profileAvatarUrl ? (
                        <img
                          src={profileAvatarUrl}
                          alt="Profile Avatar"
                          style={styles.avatarLarge}
                        />
                      ) : (
                        <div style={styles.avatarLargePlaceholder}>
                          {(profileNameInput || session.user.email || 'U').charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div>
                        <div style={styles.kicker}>USER PROFILE</div>
                        <h2 style={styles.sectionTitle}>
                          {profileNameInput || session.user.email}
                        </h2>
                        <div style={styles.mutedText}>
                          {session.user.email} · Confirmation Rate:{' '}
                          <strong style={{ color: '#4ade80' }}>{currentUserStats.rate}%</strong> ·
                          Warnings/Disputes: <strong>{currentUserStats.disputes}</strong>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div style={styles.twoCol}>
                    <div style={styles.summaryBox}>
                      <span style={styles.kicker}>AVAILABLE BALANCE</span>
                      <strong style={{ color: '#34d399', fontSize: '16px' }}>
                        {displayAvailableBalance.toFixed(2)} USDT
                      </strong>
                    </div>
                    <div style={styles.summaryBox}>
                      <span style={styles.kicker}>ESCROW HOLD (ACTIVE TRADES)</span>
                      <strong style={{ color: '#fcd34d', fontSize: '16px' }}>
                        {escrowHoldUsdt.toFixed(2)} USDT
                      </strong>
                    </div>
                  </div>

                  <label style={styles.fieldGroup}>
                    <span style={styles.fieldLabel}>Profile Picture</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => setAvatarFile(e.target.files?.[0] || null)}
                      style={styles.input}
                    />
                  </label>

                  <label style={styles.fieldGroup}>
                    <span style={styles.fieldLabel}>Display Name</span>
                    <input
                      type="text"
                      placeholder="Enter your name"
                      value={profileNameInput}
                      onChange={(e) => setProfileNameInput(e.target.value)}
                      style={styles.input}
                    />
                  </label>

                  <label style={styles.fieldGroup}>
                    <span style={styles.fieldLabel}>BEP20 Withdrawal Wallet Address</span>
                    <input
                      type="text"
                      placeholder="0x... (BEP20 USDT address)"
                      value={profileBep20Input}
                      onChange={(e) => setProfileBep20Input(e.target.value)}
                      style={styles.input}
                    />
                  </label>

                  <div style={styles.orderActions}>
                    <button type="submit" disabled={savingProfile} style={styles.primaryBtn}>
                      {savingProfile ? 'Saving profile...' : 'Save Profile'}
                    </button>
                    <a
                      href={APK_DOWNLOAD_HREF}
                      download={APK_DOWNLOAD_FILENAME}
                      style={styles.downloadAppBtn}
                    >
                      Download Android App (APK)
                    </a>
                  </div>
                </form>

                {latestRejectedWithdrawal && (
                  <div style={styles.bannerError}>
                    <div>
                      <strong>
                        Latest Withdrawal ({Number(latestRejectedWithdrawal.amount || 0).toFixed(2)}{' '}
                        USDT) was REJECTED.
                      </strong>
                    </div>
                    {rejectedWithdrawalReason && (
                      <div style={{ marginTop: '4px' }}>
                        <strong>Reason:</strong> {rejectedWithdrawalReason}
                      </div>
                    )}
                    <div style={{ marginTop: '4px', fontSize: '12px' }}>
                      You can submit a new withdrawal request below once ready.
                    </div>
                  </div>
                )}

                <form onSubmit={handleRequestWithdrawal} style={styles.card}>
                  <div style={styles.kicker}>WITHDRAWAL · ADMIN MANUAL PAYOUT</div>
                  <h3 style={styles.cardTitle}>Withdraw USDT</h3>
                  <p style={styles.mutedText}>
                    Withdrawals stay open even if trading is suspended (locked only during active
                    escrow trades). Admin verifies balance, sends USDT manually, and approves.
                  </p>

                  {hasActiveTrade && (
                    <div style={styles.bannerError}>
                      You currently have {activeMatchedTrades.length} active trade(s). Withdrawals
                      are locked while trades are active.
                    </div>
                  )}

                  <div style={styles.summaryBox}>
                    <div style={styles.summaryRow}>
                      <span>Saved BEP20 Address</span>
                      <strong style={{ fontFamily: 'monospace', fontSize: '12px' }}>
                        {profileBep20Input || 'Not set yet'}
                      </strong>
                    </div>
                    <div style={styles.summaryRow}>
                      <span>Withdrawal Fee (Set by Admin)</span>
                      <strong>{withdrawFeeUsdt.toFixed(4)} USDT</strong>
                    </div>
                  </div>

                  <label style={styles.fieldGroup}>
                    <span style={styles.fieldLabel}>Withdrawal Amount (USDT)</span>
                    <input
                      type="number"
                      step="any"
                      placeholder="0.00"
                      value={withdrawAmount}
                      onChange={(e) => setWithdrawAmount(e.target.value)}
                      style={styles.input}
                    />
                  </label>

                  <label style={styles.fieldGroup}>
                    <span style={styles.fieldLabel}>Enter Password to Confirm</span>
                    <input
                      type="password"
                      placeholder="Enter your account password"
                      value={withdrawPassword}
                      onChange={(e) => setWithdrawPassword(e.target.value)}
                      style={styles.input}
                    />
                  </label>

                  <div style={styles.summaryBox}>
                    <div style={styles.summaryRow}>
                      <span>Total Deducted on Approval</span>
                      <strong>{totalWithdrawDeduction.toFixed(4)} USDT</strong>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submittingWithdraw || hasActiveTrade}
                    style={styles.primaryBtn}
                  >
                    {submittingWithdraw ? 'Submitting withdrawal...' : 'Submit Withdrawal Request'}
                  </button>
                </form>
              </>
            )}
          </section>
        )}

        {activeTab === 'admin' && isAdmin && (
          <section style={styles.sectionStack}>
            <div style={styles.card}>
              <div style={styles.kicker}>ADMIN CONTROL PANEL · LATEST PENDING FIRST</div>
              <h2 style={styles.sectionTitle}>Admin Dashboard</h2>
              <p style={styles.mutedText}>
                Open trades, disputed deals, withdrawals, deposits, and KYC each have current items,
                history, and rejection reason inputs.
              </p>
            </div>

            <form onSubmit={handleAdminSaveSupportSettings} style={styles.card}>
              <div style={styles.kicker}>CUSTOMER SERVICE / SUPPORT LINK</div>
              <h3 style={styles.cardTitle}>Telegram, WhatsApp or Discord Link</h3>
              <p style={styles.mutedText}>
                Set the link where users can click and message you directly.
              </p>

              <div style={styles.twoCol}>
                <label style={styles.fieldGroup}>
                  <span style={styles.fieldLabel}>Support Box Title</span>
                  <input
                    type="text"
                    placeholder="e.g. Customer Service (Telegram / WhatsApp / Discord)"
                    value={supportLabelInput}
                    onChange={(e) => setSupportLabelInput(e.target.value)}
                    style={styles.input}
                  />
                </label>

                <label style={styles.fieldGroup}>
                  <span style={styles.fieldLabel}>Telegram / WhatsApp / Discord URL</span>
                  <input
                    type="text"
                    placeholder="https://t.me/your_username or https://wa.me/92..."
                    value={supportLinkInput}
                    onChange={(e) => setSupportLinkInput(e.target.value)}
                    style={styles.input}
                  />
                </label>
              </div>

              <button type="submit" style={styles.primaryBtn}>
                Save Customer Service Link
              </button>
            </form>

            {/* 1. OPEN / ACTIVE TRADES SECTION */}
            <div style={styles.card}>
              <div style={styles.cardHeaderRow}>
                <div>
                  <div style={styles.kicker}>OPEN TRADES</div>
                  <h3 style={styles.cardTitle}>
                    Open / Active Trades ({activeAdminTradesList.length})
                  </h3>
                </div>
                {closedAdminTradesList.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowTradeHistory((prev) => !prev)}
                    style={styles.secondaryBtn}
                  >
                    {showTradeHistory
                      ? 'Hide History'
                      : `History (${closedAdminTradesList.length})`}
                  </button>
                )}
              </div>

              {activeAdminTradesList.length === 0 ? (
                <p style={styles.mutedText}>No open / active matched trades right now.</p>
              ) : (
                <div style={styles.listStack}>
                  {activeAdminTradesList.map((tItem) => (
                    <div key={tItem.id} style={styles.adminDetailCard}>
                      <div style={styles.cardHeaderRow}>
                        <div>
                          <strong>
                            {tItem.pair} · {Number(tItem.quantity || 0)} coins ({tItem.status})
                          </strong>
                          <div style={styles.mutedText}>
                            Total: {Number(tItem.total_usdt || 0).toFixed(2)} USDT · Buyer:{' '}
                            {tItem.buyer_email || tItem.buyer_id || '—'} · Seller:{' '}
                            {tItem.seller_email || tItem.seller_id || '—'}
                          </div>
                        </div>
                        <div style={styles.orderActions}>
                          <button
                            type="button"
                            disabled={updatingAdmin}
                            onClick={() => handleAdminResolveTrade(tItem, 'COMPLETED')}
                            style={styles.approveBtn}
                          >
                            Release & Complete
                          </button>
                          <button
                            type="button"
                            disabled={updatingAdmin}
                            onClick={() => handleAdminResolveTrade(tItem, 'CANCELLED')}
                            style={styles.rejectBtn}
                          >
                            Cancel / Refund
                          </button>
                        </div>
                      </div>

                      <input
                        type="text"
                        placeholder="Reason if cancelling/refunding (e.g. Payment not received)"
                        value={rejectReasonInputs[`trade_${tItem.id}`] ?? ''}
                        onChange={(e) =>
                          setRejectReasonInputs((prev) => ({
                            ...prev,
                            [`trade_${tItem.id}`]: e.target.value,
                          }))
                        }
                        style={styles.input}
                      />

                      {tItem.tx_hash && (
                        <div style={styles.summaryBox}>
                          <div style={styles.kicker}>TRANSACTION HASH</div>
                          <div style={styles.hashRow}>
                            <span style={styles.monoText}>{tItem.tx_hash}</span>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyText(tItem.tx_hash, 'Transaction Hash')
                              }
                              style={styles.takeBtn}
                            >
                              Copy Hash
                            </button>
                          </div>
                        </div>
                      )}

                      {tItem.proof_url && (
                        <a
                          href={tItem.proof_url}
                          target="_blank"
                          rel="noreferrer"
                          style={{ color: '#5eead4', fontSize: '12px', fontWeight: 600 }}
                        >
                          Open screenshot proof →
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {showTradeHistory && closedAdminTradesList.length > 0 && (
                <div style={styles.listStack}>
                  <div style={styles.kicker}>CLOSED TRADES HISTORY</div>
                  {closedAdminTradesList.map((tItem) => {
                    const trSt = String(tItem.status || '').toUpperCase();
                    const trReason = getItemRejectionReason(tItem, `trade_${tItem.id}`);
                    return (
                      <div key={tItem.id} style={styles.orderRowCard}>
                        <div>
                          <strong>
                            {tItem.pair} · {Number(tItem.quantity || 0)} coins
                          </strong>
                          <div style={styles.mutedText}>
                            Total: {Number(tItem.total_usdt || 0).toFixed(2)} USDT
                          </div>
                          {trSt === 'CANCELLED' && trReason && (
                            <div style={{ color: '#fda4af', fontSize: '12px' }}>
                              Reason: {trReason}
                            </div>
                          )}
                        </div>
                        <span
                          style={{
                            ...styles.statusPill,
                            ...(trSt === 'CANCELLED' ? styles.disputeBadge : {}),
                          }}
                        >
                          {trSt}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 2. DEDICATED DISPUTED DEALS SECTION (CURRENT + HISTORY + WARNINGS/SUSPENSION) */}
            <div style={styles.takeOrderCard}>
              <div style={styles.cardHeaderRow}>
                <div>
                  <div style={styles.kicker}>DISPUTED DEALS · CURRENT & HISTORY</div>
                  <h3 style={styles.cardTitle}>
                    Disputed Deals ({currentDisputesList.length} Active ·{' '}
                    {resolvedDisputesHistoryList.length} History)
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowDisputeHistory((prev) => !prev)}
                  style={styles.secondaryBtn}
                >
                  {showDisputeHistory
                    ? 'Hide Dispute History'
                    : `Dispute History (${resolvedDisputesHistoryList.length})`}
                </button>
              </div>

              {currentDisputesList.length === 0 ? (
                <p style={styles.mutedText}>No active disputed deals right now.</p>
              ) : (
                <div style={styles.listStack}>
                  <div style={styles.kicker}>CURRENT DISPUTED DEALS</div>
                  {currentDisputesList.map((dItem) => {
                    const targetUid =
                      dItem.dispute_against_user_id || dItem.seller_id || dItem.buyer_id;
                    const targetStats = getUserCompletionStats(targetUid);
                    const targetUserObj = usersList.find((u) => u.id === targetUid) || {
                      id: targetUid,
                      name: kycNameByUserId[targetUid] || userNameById[targetUid] || targetUid,
                      email:
                        targetUid === dItem.seller_id
                          ? dItem.seller_email || ''
                          : dItem.buyer_email || '',
                    };

                    return (
                      <div key={`active_dispute_${dItem.id}`} style={styles.adminDetailCard}>
                        <div style={styles.cardHeaderRow}>
                          <div>
                            <strong>
                              {dItem.pair} · {Number(dItem.quantity || 0)} coins (DISPUTED)
                            </strong>
                            <div style={styles.mutedText}>
                              Total: {Number(dItem.total_usdt || 0).toFixed(2)} USDT · Buyer:{' '}
                              {dItem.buyer_email || dItem.buyer_id || '—'} · Seller:{' '}
                              {dItem.seller_email || dItem.seller_id || '—'}
                            </div>
                          </div>
                          <div style={styles.orderActions}>
                            <button
                              type="button"
                              disabled={updatingAdmin}
                              onClick={() => handleAdminResolveTrade(dItem, 'COMPLETED')}
                              style={styles.approveBtn}
                            >
                              Release & Complete
                            </button>
                            <button
                              type="button"
                              disabled={updatingAdmin}
                              onClick={() => handleAdminResolveTrade(dItem, 'CANCELLED')}
                              style={styles.rejectBtn}
                            >
                              Cancel / Refund
                            </button>
                          </div>
                        </div>

                        <input
                          type="text"
                          placeholder="Reason if cancelling/refunding dispute (required for Cancel / Refund)"
                          value={rejectReasonInputs[`trade_${dItem.id}`] ?? ''}
                          onChange={(e) =>
                            setRejectReasonInputs((prev) => ({
                              ...prev,
                              [`trade_${dItem.id}`]: e.target.value,
                            }))
                          }
                          style={styles.input}
                        />

                        <div style={styles.summaryBox}>
                          <div style={styles.kicker}>TRANSACTION HASH (BLOCKCHAIN CHECK)</div>
                          {dItem.tx_hash ? (
                            <div style={styles.hashRow}>
                              <span style={styles.monoText}>{dItem.tx_hash}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  handleCopyText(dItem.tx_hash, 'Transaction Hash')
                                }
                                style={styles.takeBtn}
                              >
                                Copy Hash
                              </button>
                            </div>
                          ) : (
                            <span style={styles.mutedText}>No transaction hash provided yet.</span>
                          )}
                        </div>

                        <div style={styles.summaryBox}>
                          <div style={styles.kicker}>DISPUTE REASON (BUYER)</div>
                          <div style={{ fontSize: '13px', color: '#fda4af' }}>
                            {dItem.dispute_reason || 'No dispute reason recorded.'}
                          </div>
                        </div>

                        <div style={styles.summaryBox}>
                          <div style={styles.kicker}>SELLER RESPONSE / DETAILS</div>
                          <div style={{ fontSize: '13px', color: '#e2e8f0' }}>
                            {dItem.seller_dispute_response ||
                              'Seller has not submitted dispute details yet.'}
                          </div>
                        </div>

                        {targetUid && (
                          <div style={styles.summaryBox}>
                            <div style={styles.kicker}>
                              PARTY WARNINGS & SUSPENSION ({targetStats.disputes}/
                              {MAX_DISPUTES_BEFORE_SUSPEND})
                            </div>
                            <div style={styles.hashRow}>
                              <span style={styles.mutedText}>
                                User:{' '}
                                <strong>
                                  {kycNameByUserId[targetUid] ||
                                    userNameById[targetUid] ||
                                    targetUid}
                                </strong>
                              </span>
                              <div style={styles.orderActions}>
                                <button
                                  type="button"
                                  disabled={updatingAdmin || targetStats.disputes <= 0}
                                  onClick={() =>
                                    handleAdminAdjustWarnings(targetUserObj, 'MINUS_ONE')
                                  }
                                  style={styles.secondaryBtn}
                                >
                                  -1 Warning
                                </button>
                                <button
                                  type="button"
                                  disabled={updatingAdmin || targetStats.disputes <= 0}
                                  onClick={() =>
                                    handleAdminAdjustWarnings(targetUserObj, 'RESET_ZERO')
                                  }
                                  style={styles.takeBtn}
                                >
                                  Reset Warnings (0)
                                </button>
                                <button
                                  type="button"
                                  disabled={updatingAdmin}
                                  onClick={() => handleAdminReinstateUser(targetUserObj)}
                                  style={styles.approveBtn}
                                >
                                  Lift Suspension
                                </button>
                              </div>
                            </div>
                          </div>
                        )}

                        {dItem.proof_url && (
                          <a
                            href={dItem.proof_url}
                            target="_blank"
                            rel="noreferrer"
                            style={{ color: '#5eead4', fontSize: '12px', fontWeight: 600 }}
                          >
                            Open screenshot proof →
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {showDisputeHistory && (
                <div style={styles.listStack}>
                  <div style={styles.kicker}>
                    DISPUTE HISTORY ({resolvedDisputesHistoryList.length})
                  </div>
                  {resolvedDisputesHistoryList.length === 0 ? (
                    <p style={styles.mutedText}>
                      No decided disputes in history yet. Once a disputed deal is marked Complete
                      or Cancelled, its full record appears here.
                    </p>
                  ) : (
                    resolvedDisputesHistoryList.map((hItem) => {
                      const hSt = String(hItem.status || '').toUpperCase();
                      const hReason = getItemRejectionReason(hItem, `trade_${hItem.id}`);
                      return (
                        <div key={`dispute_hist_${hItem.id}`} style={styles.adminDetailCard}>
                          <div style={styles.cardHeaderRow}>
                            <div>
                              <strong>
                                {hItem.pair} · {Number(hItem.quantity || 0)} coins ·{' '}
                                {Number(hItem.total_usdt || 0).toFixed(2)} USDT
                              </strong>
                              <div style={styles.mutedText}>
                                Buyer: {hItem.buyer_email || hItem.buyer_id || '—'} · Seller:{' '}
                                {hItem.seller_email || hItem.seller_id || '—'}
                              </div>
                              {hItem.updated_at && (
                                <div style={styles.helperText}>
                                  Decided At: {new Date(hItem.updated_at).toLocaleString()}
                                </div>
                              )}
                            </div>
                            <span
                              style={{
                                ...styles.statusPill,
                                ...(hSt === 'CANCELLED' ? styles.disputeBadge : {}),
                              }}
                            >
                              DECISION: {hSt}
                            </span>
                          </div>

                          {hSt === 'CANCELLED' && hReason && (
                            <div style={styles.bannerError}>
                              <strong>Admin Cancellation / Refund Reason:</strong> {hReason}
                            </div>
                          )}

                          <div style={styles.summaryBox}>
                            <div style={styles.kicker}>BUYER DISPUTE REASON</div>
                            <div style={{ fontSize: '13px', color: '#fda4af' }}>
                              {hItem.dispute_reason || '—'}
                            </div>
                          </div>

                          <div style={styles.summaryBox}>
                            <div style={styles.kicker}>SELLER DISPUTE RESPONSE / DETAILS</div>
                            <div style={{ fontSize: '13px', color: '#e2e8f0' }}>
                              {hItem.seller_dispute_response ||
                                'No seller response recorded.'}
                            </div>
                          </div>

                          <div style={styles.summaryBox}>
                            <div style={styles.kicker}>TRANSACTION HASH</div>
                            {hItem.tx_hash ? (
                              <div style={styles.hashRow}>
                                <span style={styles.monoText}>{hItem.tx_hash}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyText(hItem.tx_hash, 'Transaction Hash')
                                  }
                                  style={styles.secondaryBtn}
                                >
                                  Copy Hash
                                </button>
                              </div>
                            ) : (
                              <span style={styles.mutedText}>—</span>
                            )}
                          </div>

                          {hItem.proof_url && (
                            <a
                              href={hItem.proof_url}
                              target="_blank"
                              rel="noreferrer"
                              style={{ color: '#5eead4', fontSize: '12px', fontWeight: 600 }}
                            >
                              Open proof screenshot →
                            </a>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* WARNINGS, SUSPENSIONS & APPEALS SECTION */}
            <div style={styles.card}>
              <div style={styles.kicker}>WARNINGS, SUSPENSIONS & LAST APPEALS</div>
              <h3 style={styles.cardTitle}>
                Manage Warnings & Suspensions ({moderationUsersList.length})
              </h3>
              {moderationUsersList.length === 0 ? (
                <p style={styles.mutedText}>No flagged, warned, or suspended users right now.</p>
              ) : (
                <div style={styles.listStack}>
                  {moderationUsersList.map((u) => renderModerationUserRow(u.id, u.email))}
                </div>
              )}
            </div>

            {/* 3. WITHDRAWALS SECTION */}
            <div style={styles.card}>
              <div style={styles.cardHeaderRow}>
                <div>
                  <div style={styles.kicker}>LATEST WITHDRAWAL APPROVALS</div>
                  <h3 style={styles.cardTitle}>
                    Pending Withdrawals ({pendingWithdrawalsList.length})
                  </h3>
                </div>
                {closedWithdrawalsList.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowWithdrawHistory((prev) => !prev)}
                    style={styles.secondaryBtn}
                  >
                    {showWithdrawHistory
                      ? 'Hide History'
                      : `History (${closedWithdrawalsList.length})`}
                  </button>
                )}
              </div>

              {pendingWithdrawalsList.length === 0 ? (
                <p style={styles.mutedText}>No pending withdrawal approvals right now.</p>
              ) : (
                <div style={styles.listStack}>
                  {pendingWithdrawalsList.map((wd) => {
                    const userRec = usersList.find(
                      (u) =>
                        (wd.user_id && u.id === wd.user_id) ||
                        (wd.user_email &&
                          u.email &&
                          u.email.toLowerCase() === wd.user_email.toLowerCase())
                    );
                    const currentUserBal =
                      Number(
                        userRec?.available_balance ??
                          userRec?.balance ??
                          userRec?.usdt_balance ??
                          0
                      ) || 0;

                    return (
                      <div key={wd.id} style={styles.adminDetailCard}>
                        <div style={styles.cardHeaderRow}>
                          <div>
                            <strong>
                              {Number(wd.amount || 0).toFixed(2)} USDT · PENDING
                            </strong>
                            <div style={styles.mutedText}>
                              User: {wd.user_name || wd.user_email || wd.user_id} · Current
                              Balance: <strong>{currentUserBal.toFixed(2)} USDT</strong>
                            </div>
                            <div style={styles.mutedText}>
                              Fee: {Number(wd.fee_usdt ?? withdrawFeeUsdt).toFixed(4)} USDT · BEP20:{' '}
                              <span style={{ fontFamily: 'monospace' }}>{wd.bep20_address}</span>
                            </div>
                          </div>
                          <div style={styles.orderActions}>
                            <button
                              type="button"
                              disabled={updatingAdmin}
                              onClick={() => handleAdminApproveWithdrawal(wd)}
                              style={styles.approveBtn}
                            >
                              Approve & Deduct
                            </button>
                            <button
                              type="button"
                              disabled={updatingAdmin}
                              onClick={() => handleAdminRejectWithdrawal(wd)}
                              style={styles.rejectBtn}
                            >
                              Reject
                            </button>
                          </div>
                        </div>

                        <input
                          type="text"
                          placeholder="Rejection reason (e.g. Blockchain not working, Invalid address)"
                          value={rejectReasonInputs[`wd_${wd.id}`] ?? ''}
                          onChange={(e) =>
                            setRejectReasonInputs((prev) => ({
                              ...prev,
                              [`wd_${wd.id}`]: e.target.value,
                            }))
                          }
                          style={styles.input}
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              {showWithdrawHistory && closedWithdrawalsList.length > 0 && (
                <div style={styles.listStack}>
                  <div style={styles.kicker}>CLOSED WITHDRAWAL HISTORY</div>
                  {closedWithdrawalsList.map((wd) => {
                    const wdSt = String(wd.status || '').toUpperCase();
                    const wdReason = getItemRejectionReason(wd, `wd_${wd.id}`);
                    return (
                      <div key={wd.id} style={styles.orderRowCard}>
                        <div>
                          <strong>
                            {Number(wd.amount || 0).toFixed(2)} USDT ·{' '}
                            {wd.user_name || wd.user_email || wd.user_id}
                          </strong>
                          <div style={styles.mutedText}>
                            BEP20: <span style={{ fontFamily: 'monospace' }}>{wd.bep20_address}</span>
                          </div>
                          {wdSt === 'REJECTED' && wdReason && (
                            <div style={{ color: '#fda4af', fontSize: '12px' }}>
                              Reason: {wdReason}
                            </div>
                          )}
                        </div>
                        <span
                          style={{
                            ...styles.statusPill,
                            ...(wdSt === 'REJECTED' ? styles.disputeBadge : {}),
                          }}
                        >
                          {wdSt}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 4. KYC SECTION */}
            <div style={styles.card}>
              <div style={styles.cardHeaderRow}>
                <div>
                  <div style={styles.kicker}>LATEST KYC APPROVALS</div>
                  <h3 style={styles.cardTitle}>
                    Pending KYC ({pendingKycList.length})
                  </h3>
                </div>
                {closedKycList.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowKycHistory((prev) => !prev)}
                    style={styles.secondaryBtn}
                  >
                    {showKycHistory ? 'Hide History' : `History (${closedKycList.length})`}
                  </button>
                )}
              </div>

              {pendingKycList.length === 0 ? (
                <p style={styles.mutedText}>No pending KYC requests right now.</p>
              ) : (
                <div style={styles.listStack}>
                  {pendingKycList.map((kycItem) => (
                    <div key={kycItem.id} style={styles.adminDetailCard}>
                      <div style={styles.cardHeaderRow}>
                        <div>
                          <strong>
                            {kycItem.full_name || 'User'} · ID: {kycItem.id_number || '—'} (PENDING)
                          </strong>
                          <div style={styles.mutedText}>
                            Email: {kycItem.user_email || kycItem.user_id}
                          </div>
                          <div style={styles.orderActions}>
                            {kycItem.front_id_url && (
                              <a
                                href={kycItem.front_id_url}
                                target="_blank"
                                rel="noreferrer"
                                style={{ color: '#5eead4', fontSize: '12px' }}
                              >
                                Front ID
                              </a>
                            )}
                            {kycItem.back_id_url && (
                              <a
                                href={kycItem.back_id_url}
                                target="_blank"
                                rel="noreferrer"
                                style={{ color: '#5eead4', fontSize: '12px' }}
                              >
                                Back ID
                              </a>
                            )}
                            {kycItem.selfie_url && (
                              <a
                                href={kycItem.selfie_url}
                                target="_blank"
                                rel="noreferrer"
                                style={{ color: '#5eead4', fontSize: '12px' }}
                              >
                                Selfie
                              </a>
                            )}
                          </div>
                        </div>
                        <div style={styles.orderActions}>
                          <button
                            type="button"
                            disabled={updatingAdmin}
                            onClick={() => handleAdminKycAction(kycItem, 'APPROVED')}
                            style={styles.approveBtn}
                          >
                            Approve KYC
                          </button>
                          <button
                            type="button"
                            disabled={updatingAdmin}
                            onClick={() => handleAdminKycAction(kycItem, 'REJECTED')}
                            style={styles.rejectBtn}
                          >
                            Reject
                          </button>
                        </div>
                      </div>

                      <input
                        type="text"
                        placeholder="Rejection reason (e.g. Duplicate account, Suspicious, Fake)"
                        value={rejectReasonInputs[`kyc_${kycItem.id}`] ?? ''}
                        onChange={(e) =>
                          setRejectReasonInputs((prev) => ({
                            ...prev,
                            [`kyc_${kycItem.id}`]: e.target.value,
                          }))
                        }
                        style={styles.input}
                      />
                    </div>
                  ))}
                </div>
              )}

              {showKycHistory && closedKycList.length > 0 && (
                <div style={styles.listStack}>
                  <div style={styles.kicker}>CLOSED KYC HISTORY</div>
                  {closedKycList.map((kycItem) => {
                    const kycSt = String(kycItem.status || '').toUpperCase();
                    const kycReason = getItemRejectionReason(kycItem, `kyc_${kycItem.id}`);
                    return (
                      <div key={kycItem.id} style={styles.orderRowCard}>
                        <div>
                          <strong>
                            {kycItem.full_name || 'User'} · ID: {kycItem.id_number || '—'}
                          </strong>
                          <div style={styles.mutedText}>
                            {kycItem.user_email || kycItem.user_id}
                          </div>
                          {kycSt === 'REJECTED' && kycReason && (
                            <div style={{ color: '#fda4af', fontSize: '12px' }}>
                              Reason: {kycReason}
                            </div>
                          )}
                        </div>
                        <span
                          style={{
                            ...styles.statusPill,
                            ...(kycSt === 'REJECTED' ? styles.disputeBadge : {}),
                          }}
                        >
                          {kycSt}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 5. DEPOSITS SECTION */}
            <div style={styles.card}>
              <div style={styles.cardHeaderRow}>
                <div>
                  <div style={styles.kicker}>LATEST DEPOSIT APPROVALS</div>
                  <h3 style={styles.cardTitle}>
                    Pending Deposits ({pendingDepositsList.length})
                  </h3>
                </div>
                {closedDepositsList.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowDepositHistory((prev) => !prev)}
                    style={styles.secondaryBtn}
                  >
                    {showDepositHistory
                      ? 'Hide History'
                      : `History (${closedDepositsList.length})`}
                  </button>
                )}
              </div>

              {pendingDepositsList.length === 0 ? (
                <p style={styles.mutedText}>No pending deposits right now.</p>
              ) : (
                <div style={styles.listStack}>
                  {pendingDepositsList.map((dep) => (
                    <div key={dep.id} style={styles.adminDetailCard}>
                      <div style={styles.cardHeaderRow}>
                        <div>
                          <strong>
                            {getDepositAmount(dep).toFixed(2)} USDT · PENDING
                          </strong>
                          <div style={styles.mutedText}>
                            User: {dep.user_email || dep.user_name || dep.user_id || '—'} · Ref:{' '}
                            {dep.tx_reference || dep.hash_id || '—'}
                          </div>
                          {dep.proof_url && (
                            <div style={styles.helperText}>
                              Proof:{' '}
                              <a
                                href={dep.proof_url}
                                target="_blank"
                                rel="noreferrer"
                                style={{ color: '#5eead4' }}
                              >
                                Open receipt
                              </a>
                            </div>
                          )}
                        </div>
                        <div style={styles.orderActions}>
                          <button
                            type="button"
                            disabled={updatingAdmin}
                            onClick={() => handleAdminDepositAction(dep, 'APPROVED')}
                            style={styles.approveBtn}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={updatingAdmin}
                            onClick={() => handleAdminDepositAction(dep, 'REJECTED')}
                            style={styles.rejectBtn}
                          >
                            Reject
                          </button>
                        </div>
                      </div>

                      <input
                        type="text"
                        placeholder="Rejection reason (e.g. Not received, Different quantity received)"
                        value={rejectReasonInputs[`dep_${dep.id}`] ?? ''}
                        onChange={(e) =>
                          setRejectReasonInputs((prev) => ({
                            ...prev,
                            [`dep_${dep.id}`]: e.target.value,
                          }))
                        }
                        style={styles.input}
                      />
                    </div>
                  ))}
                </div>
              )}

              {showDepositHistory && closedDepositsList.length > 0 && (
                <div style={styles.listStack}>
                  <div style={styles.kicker}>CLOSED DEPOSIT HISTORY</div>
                  {closedDepositsList.map((dep) => {
                    const depStatus = String(
                      depositStatusOverrides[dep.id] || dep.status || ''
                    ).toUpperCase();
                    const depReason = getItemRejectionReason(dep, `dep_${dep.id}`);
                    return (
                      <div key={dep.id} style={styles.orderRowCard}>
                        <div>
                          <strong>
                            {getDepositAmount(dep).toFixed(2)} USDT ·{' '}
                            {dep.user_email || dep.user_name || dep.user_id || '—'}
                          </strong>
                          <div style={styles.mutedText}>
                            Ref: {dep.tx_reference || dep.hash_id || '—'}
                          </div>
                          {depStatus === 'REJECTED' && depReason && (
                            <div style={{ color: '#fda4af', fontSize: '12px' }}>
                              Reason: {depReason}
                            </div>
                          )}
                        </div>
                        <span
                          style={{
                            ...styles.statusPill,
                            ...(depStatus === 'REJECTED' ? styles.disputeBadge : {}),
                          }}
                        >
                          {depStatus}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div style={styles.card}>
              <div style={styles.kicker}>TRADING PAIRS</div>
              <h3 style={styles.cardTitle}>Add or Remove Pairs ({pairs.length})</h3>

              <form onSubmit={handleAdminAddPair} style={styles.authForm}>
                <input
                  type="text"
                  placeholder="New pair (e.g. BNB/USDT)"
                  value={newPairInput}
                  onChange={(e) => setNewPairInput(e.target.value)}
                  style={styles.inputCompact}
                />
                <button type="submit" style={styles.primaryBtnCompact}>
                  + Add Pair
                </button>
              </form>

              <div style={styles.listStack}>
                {pairs.map((p) => (
                  <div key={p} style={styles.orderRowCard}>
                    <strong>{p}</strong>
                    <button
                      type="button"
                      onClick={() => handleAdminRemovePair(p)}
                      style={styles.rejectBtn}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <form onSubmit={handleAdminSaveFeeSettings} style={styles.card}>
              <div style={styles.kicker}>FEE CONFIGURATION</div>
              <h3 style={styles.cardTitle}>Trade Fees (% or Fixed), Payer Mode & Withdrawal Fee</h3>

              <div style={styles.twoCol}>
                <label style={styles.fieldGroup}>
                  <span style={styles.fieldLabel}>Trade Fee Type</span>
                  <select
                    value={feeTypeInput}
                    onChange={(e) => setFeeTypeInput(e.target.value)}
                    style={styles.input}
                  >
                    <option value="PERCENTAGE">Percentage (% of Trade USDT)</option>
                    <option value="FIXED_USDT">Fixed Amount (USDT)</option>
                  </select>
                </label>

                <label style={styles.fieldGroup}>
                  <span style={styles.fieldLabel}>
                    {feeTypeInput === 'PERCENTAGE'
                      ? 'Trade Fee Percentage (%)'
                      : 'Fixed Trade Fee (USDT)'}
                  </span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={feeValueInput}
                    onChange={(e) => setFeeValueInput(e.target.value)}
                    style={styles.input}
                  />
                </label>

                <label style={styles.fieldGroup}>
                  <span style={styles.fieldLabel}>Who Pays Trade Fee?</span>
                  <select
                    value={feeModeInput}
                    onChange={(e) => setFeeModeInput(e.target.value)}
                    style={styles.input}
                  >
                    <option value="SPLIT_50_50">Half Split (50% Buyer / 50% Seller)</option>
                    <option value="BUYER_ALL">All Fees Paid by Buyer</option>
                    <option value="SELLER_ALL">All Fees Paid by Seller</option>
                  </select>
                </label>

                <label style={styles.fieldGroup}>
                  <span style={styles.fieldLabel}>Withdrawal Fee per Request (USDT)</span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={withdrawFeeInput}
                    onChange={(e) => setWithdrawFeeInput(e.target.value)}
                    style={styles.input}
                  />
                </label>
              </div>

              <div style={styles.summaryBox}>
                <div style={styles.summaryRow}>
                  <span>Active Trade Fee Rule</span>
                  <strong>{feeSummaryLabel}</strong>
                </div>
                <div style={styles.summaryRow}>
                  <span>Sample 100 USDT Trade Fee</span>
                  <strong>
                    {computeTotalTradeFeeUsdt(
                      100,
                      feeTypeInput,
                      parseFloat(feeValueInput) || 0
                    ).toFixed(4)}{' '}
                    USDT
                  </strong>
                </div>
                <div style={styles.summaryRow}>
                  <span>Active Withdrawal Fee</span>
                  <strong>{withdrawFeeUsdt.toFixed(4)} USDT</strong>
                </div>
              </div>

              <button type="submit" style={styles.primaryBtn}>
                Save Fee Settings
              </button>
            </form>

            <div style={styles.card}>
              <div style={styles.kicker}>USER BALANCES & STATS</div>
              <h3 style={styles.cardTitle}>App Users ({usersList.length})</h3>
              {usersList.length === 0 ? (
                <p style={styles.mutedText}>No profiles found in app_users.</p>
              ) : (
                <div style={styles.listStack}>
                  {usersList.map((u) => {
                    const rowKey = u.id;
                    if (!rowKey) return null;
                    const uStats = getUserCompletionStats(rowKey);
                    return (
                      <div key={rowKey} style={styles.adminItemCard}>
                        <div>
                          <strong>{kycNameByUserId[rowKey] || u.name || u.email || rowKey}</strong>
                          <div style={styles.mutedText}>
                            Completion: {uStats.rate}% · Warnings/Disputes: {uStats.disputes}
                          </div>
                        </div>
                        <div style={styles.orderActions}>
                          <input
                            type="number"
                            step="any"
                            value={balanceInputs[rowKey] ?? '0'}
                            onChange={(e) =>
                              setBalanceInputs((prev) => ({
                                ...prev,
                                [rowKey]: e.target.value,
                              }))
                            }
                            style={styles.balanceInputCompact}
                          />
                          <button
                            type="button"
                            disabled={updatingAdmin}
                            onClick={() => handleAdminSaveBalance(u)}
                            style={styles.secondaryBtn}
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

const styles = {
  page: {
    minHeight: '100vh',
    backgroundColor: '#070d12',
    color: '#e6edf3',
    padding: '16px',
    fontFamily: 'system-ui, -apple-system, sans-serif',
  },
  container: {
    maxWidth: '680px',
    margin: '0 auto',
    display: 'flex',
    flexDirection: 'column',
    gap: '14px',
  },
  toastPopup: {
    position: 'fixed',
    top: '14px',
    left: '50%',
    transform: 'translateX(-50%)',
    width: 'calc(100% - 28px)',
    maxWidth: '540px',
    padding: '12px 14px',
    borderRadius: '12px',
    zIndex: 9999,
    boxShadow: '0 10px 28px rgba(0, 0, 0, 0.55)',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  toastSuccess: {
    backgroundColor: '#0d2b25',
    border: '1px solid #34d399',
    color: '#d1fae5',
  },
  toastError: {
    backgroundColor: '#2c1116',
    border: '1px solid #fb7185',
    color: '#ffe4e6',
  },
  toastHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '10px',
  },
  toastCloseBtn: {
    padding: '4px 8px',
    borderRadius: '6px',
    border: '1px solid rgba(255,255,255,0.2)',
    backgroundColor: 'rgba(0,0,0,0.25)',
    color: '#fff',
    fontSize: '12px',
    fontWeight: 700,
    cursor: 'pointer',
  },
  avatarImg: {
    width: '40px',
    height: '40px',
    borderRadius: '10px',
    objectFit: 'cover',
    border: '1px solid #2dd4bf',
  },
  avatarLarge: {
    width: '56px',
    height: '56px',
    borderRadius: '14px',
    objectFit: 'cover',
    border: '1px solid #2dd4bf',
  },
  avatarLargePlaceholder: {
    width: '56px',
    height: '56px',
    borderRadius: '14px',
    backgroundColor: '#112926',
    color: '#34d399',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '22px',
    fontWeight: 700,
    border: '1px solid #2dd4bf',
  },
  escrowNote: {
    fontSize: '11px',
    color: '#fcd34d',
    marginTop: '3px',
    fontWeight: 600,
  },
  timerBox: {
    padding: '10px 12px',
    borderRadius: '10px',
    backgroundColor: '#10242c',
    border: '1px solid #2dd4bf',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '10px',
    fontSize: '12px',
    color: '#cbd5e1',
  },
  timerValue: {
    fontFamily: 'monospace',
    fontSize: '15px',
    color: '#5eead4',
  },
  modalBackdrop: {
    position: 'fixed',
    inset: 0,
    backgroundColor: 'rgba(3, 7, 11, 0.85)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '16px',
    zIndex: 50,
    overflowY: 'auto',
  },
  modalCard: {
    width: '100%',
    maxWidth: '520px',
    maxHeight: '90vh',
    overflowY: 'auto',
    padding: '18px',
    borderRadius: '14px',
    backgroundColor: '#0d1720',
    border: '1px solid #2dd4bf',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  kycLockBanner: {
    padding: '12px 14px',
    borderRadius: '12px',
    backgroundColor: '#2a1d0b',
    border: '1px solid #925c16',
    color: '#fcd34d',
    fontSize: '13px',
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '10px',
  },
  authBar: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
    padding: '10px 12px',
    borderRadius: '12px',
    backgroundColor: '#0e1821',
    border: '1px solid #1b2c3b',
  },
  authStack: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    width: '100%',
  },
  authModeRow: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '8px',
  },
  modePill: {
    padding: '6px 12px',
    borderRadius: '8px',
    border: '1px solid #223647',
    backgroundColor: '#081017',
    color: '#94a3b8',
    fontSize: '12px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  modePillActive: {
    backgroundColor: '#122c2b',
    borderColor: '#2dd4bf',
    color: '#5eead4',
  },
  authEmail: {
    fontSize: '13px',
    color: '#cbd5e1',
  },
  authForm: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: '8px',
    width: '100%',
  },
  headerCard: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
    padding: '16px',
    borderRadius: '14px',
    backgroundColor: '#0d1720',
    border: '1px solid #1a2b3a',
  },
  brandRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
  },
  logoBadge: {
    width: '40px',
    height: '40px',
    borderRadius: '10px',
    backgroundColor: '#112926',
    color: '#34d399',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontWeight: 700,
  },
  title: {
    margin: 0,
    fontSize: '18px',
    fontWeight: 700,
  },
  subtitleRow: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: '10px',
    marginTop: '4px',
  },
  subtitle: {
    fontSize: '13px',
    color: '#94a3b8',
  },
  statusDot: {
    fontSize: '12px',
    color: '#34d399',
    fontWeight: 600,
  },
  balanceBox: {
    padding: '10px 14px',
    borderRadius: '10px',
    backgroundColor: '#09121a',
    border: '1px solid #182a38',
    textAlign: 'right',
  },
  balanceLabel: {
    fontSize: '10px',
    letterSpacing: '0.06em',
    color: '#94a3b8',
  },
  balanceValue: {
    fontSize: '18px',
    fontWeight: 700,
    color: '#34d399',
    marginTop: '2px',
  },
  tabs: {
    display: 'grid',
    borderBottom: '1px solid #1b2c3b',
  },
  tabBtn: {
    padding: '12px 6px',
    background: 'transparent',
    border: 'none',
    borderBottom: '2px solid transparent',
    color: '#94a3b8',
    fontSize: '12px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  tabActive: {
    color: '#f8fafc',
    borderBottomColor: '#2dd4bf',
  },
  sectionStack: {
    display: 'flex',
    flexDirection: 'column',
    gap: '14px',
  },
  card: {
    padding: '16px',
    borderRadius: '14px',
    backgroundColor: '#0d1720',
    border: '1px solid #1a2b3a',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  takeOrderCard: {
    padding: '16px',
    borderRadius: '14px',
    backgroundColor: '#0c1e24',
    border: '1px solid #2dd4bf',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  cardHeaderRow: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: '12px',
  },
  kicker: {
    fontSize: '11px',
    letterSpacing: '0.07em',
    color: '#8da2b5',
    fontWeight: 600,
  },
  sectionTitle: {
    margin: '4px 0',
    fontSize: '22px',
    fontWeight: 700,
  },
  cardTitle: {
    margin: '4px 0 0',
    fontSize: '18px',
    fontWeight: 700,
  },
  mutedText: {
    margin: 0,
    fontSize: '13px',
    color: '#94a3b8',
  },
  helperText: {
    fontSize: '12px',
    color: '#8da2b5',
  },
  statBox: {
    textAlign: 'right',
  },
  statNumber: {
    fontSize: '22px',
    fontWeight: 700,
  },
  pairRow: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '8px',
  },
  pairChip: {
    padding: '6px 12px',
    borderRadius: '8px',
    border: '1px solid #223647',
    backgroundColor: '#09121a',
    color: '#cbd5e1',
    fontSize: '12px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  pairChipActive: {
    backgroundColor: '#122c2b',
    borderColor: '#2dd4bf',
    color: '#5eead4',
  },
  sideSwitch: {
    display: 'flex',
    gap: '6px',
    backgroundColor: '#09121a',
    padding: '4px',
    borderRadius: '10px',
    border: '1px solid #1b2c3b',
  },
  sideBtn: {
    padding: '6px 12px',
    borderRadius: '7px',
    border: 'none',
    backgroundColor: 'transparent',
    color: '#94a3b8',
    fontSize: '12px',
    fontWeight: 700,
    cursor: 'pointer',
  },
  buyActive: {
    backgroundColor: '#133824',
    color: '#4ade80',
  },
  sellActive: {
    backgroundColor: '#3b151a',
    color: '#fb7185',
  },
  twoCol: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
    gap: '12px',
  },
  fieldGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  fieldLabel: {
    fontSize: '13px',
    fontWeight: 600,
    color: '#e2e8f0',
  },
  input: {
    padding: '11px 12px',
    borderRadius: '10px',
    border: '1px solid #223647',
    backgroundColor: '#081017',
    color: '#f8fafc',
    fontSize: '14px',
  },
  inputCompact: {
    flex: 1,
    minWidth: '160px',
    padding: '8px 10px',
    borderRadius: '8px',
    border: '1px solid #223647',
    backgroundColor: '#081017',
    color: '#f8fafc',
    fontSize: '13px',
  },
  balanceInputCompact: {
    width: '100px',
    padding: '7px 9px',
    borderRadius: '8px',
    border: '1px solid #223647',
    backgroundColor: '#081017',
    color: '#f8fafc',
    fontSize: '13px',
  },
  summaryBox: {
    padding: '12px',
    borderRadius: '10px',
    backgroundColor: '#09121a',
    border: '1px solid #182a38',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  summaryRow: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: '8px',
    fontSize: '13px',
  },
  hashRow: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
  },
  primaryBtn: {
    padding: '12px 16px',
    borderRadius: '10px',
    border: 'none',
    backgroundColor: '#4ade80',
    color: '#062012',
    fontSize: '15px',
    fontWeight: 700,
    cursor: 'pointer',
  },
  sellSubmitBtn: {
    backgroundColor: '#fb7185',
    color: '#28070c',
  },
  primaryBtnCompact: {
    padding: '8px 14px',
    borderRadius: '8px',
    border: 'none',
    backgroundColor: '#4ade80',
    color: '#062012',
    fontSize: '13px',
    fontWeight: 700,
    cursor: 'pointer',
  },
  secondaryBtn: {
    padding: '8px 12px',
    borderRadius: '8px',
    border: '1px solid #263d52',
    backgroundColor: '#122130',
    color: '#e2e8f0',
    fontSize: '12px',
    fontWeight: 600,
    cursor: 'pointer',
    alignSelf: 'flex-start',
  },
  downloadAppBtn: {
    padding: '8px 12px',
    borderRadius: '8px',
    border: '1px solid #2dd4bf',
    backgroundColor: '#122c2b',
    color: '#5eead4',
    fontSize: '12px',
    fontWeight: 700,
    textDecoration: 'none',
    display: 'inline-flex',
    alignItems: 'center',
    cursor: 'pointer',
  },
  takeBtn: {
    padding: '7px 12px',
    borderRadius: '8px',
    border: 'none',
    backgroundColor: '#2dd4bf',
    color: '#04201e',
    fontSize: '12px',
    fontWeight: 700,
    cursor: 'pointer',
  },
  approveBtn: {
    padding: '7px 12px',
    borderRadius: '8px',
    border: 'none',
    backgroundColor: '#4ade80',
    color: '#062012',
    fontSize: '12px',
    fontWeight: 700,
    cursor: 'pointer',
  },
  approveLinkBtn: {
    padding: '7px 12px',
    borderRadius: '8px',
    backgroundColor: '#4ade80',
    color: '#062012',
    fontSize: '12px',
    fontWeight: 700,
    textDecoration: 'none',
    display: 'inline-block',
  },
  rejectBtn: {
    padding: '7px 12px',
    borderRadius: '8px',
    border: 'none',
    backgroundColor: '#fb7185',
    color: '#28070c',
    fontSize: '12px',
    fontWeight: 700,
    cursor: 'pointer',
  },
  addressCard: {
    padding: '12px',
    borderRadius: '10px',
    backgroundColor: '#09121a',
    border: '1px solid #1d3040',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  monoText: {
    fontFamily: 'monospace',
    fontSize: '13px',
    color: '#f8fafc',
    wordBreak: 'break-all',
  },
  monoBox: {
    fontFamily: 'monospace',
    fontSize: '13px',
    padding: '10px 12px',
    borderRadius: '8px',
    backgroundColor: '#09121a',
    border: '1px solid #182a38',
    wordBreak: 'break-all',
    flex: 1,
  },
  badge: {
    padding: '4px 10px',
    borderRadius: '999px',
    backgroundColor: '#132433',
    color: '#cbd5e1',
    fontSize: '12px',
    fontWeight: 600,
  },
  statusPill: {
    padding: '4px 10px',
    borderRadius: '999px',
    backgroundColor: '#0f2d28',
    color: '#34d399',
    fontSize: '12px',
    fontWeight: 700,
  },
  disputeBadge: {
    backgroundColor: '#3b151a',
    color: '#fda4af',
  },
  emptyState: {
    padding: '28px 16px',
    borderRadius: '10px',
    border: '1px dashed #223647',
    textAlign: 'center',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  emptyTitle: {
    fontSize: '16px',
    fontWeight: 700,
  },
  listStack: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  orderRowCard: {
    padding: '12px',
    borderRadius: '10px',
    backgroundColor: '#09121a',
    border: '1px solid #182a38',
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '10px',
  },
  adminItemCard: {
    padding: '12px',
    borderRadius: '10px',
    backgroundColor: '#09121a',
    border: '1px solid #182a38',
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '10px',
  },
  adminDetailCard: {
    padding: '14px',
    borderRadius: '12px',
    backgroundColor: '#09121a',
    border: '1px solid #1f3344',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  orderActions: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: '8px',
  },
  formStack: {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    marginTop: '4px',
  },
  banner: {
    padding: '10px 14px',
    borderRadius: '10px',
    fontSize: '13px',
    fontWeight: 600,
  },
  bannerSuccess: {
    backgroundColor: '#0f2d28',
    color: '#6ee7b7',
    border: '1px solid #1e594d',
  },
  bannerError: {
    backgroundColor: '#2d1216',
    color: '#fda4af',
    border: '1px solid #6b222c',
  },
};
