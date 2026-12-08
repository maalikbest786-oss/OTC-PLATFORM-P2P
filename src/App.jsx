import React, { useEffect, useMemo, useState } from 'react';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://wobyttuvrgrzjyakvhkk.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_XM7hPwvPrridh6zqFORX0g_pq0CM6U7';
const STORAGE_BUCKET = 'deposit-proofs';
const DEPOSIT_ADDRESS = '0xD54f0CA87eCf1bd87aF4A26551dd88fB1c130f7D';

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

const INITIAL_PAIRS = [
  'SIDRA/USDT',
  'RUBI/USDT',
  'TIKCOIN/USDT',
  'ITL/USDT',
  'ITLG/USDT',
  'VERY/USDT',
];
const FEE_RATE_SPLIT = 0.5;
const DEFAULT_FEE_USDT = 1.0;

export default function App() {
  const [activeTab, setActiveTab] = useState('order_book'); // 'order_book' | 'active_trades' | 'deposits'
  const [selectedPair, setSelectedPair] = useState(INITIAL_PAIRS[0]);
  const [orderSide, setOrderSide] = useState('buy'); // 'buy' | 'sell'
  const [session, setSession] = useState(null);
  const [authEmail, setAuthEmail] = useState('');
  const [authMessage, setAuthMessage] = useState('');

  // Balance & database state
  const [availableBalance, setAvailableBalance] = useState(0);
  const [orders, setOrders] = useState([]);
  const [trades, setTrades] = useState([]);
  const [loadingData, setLoadingData] = useState(true);
  const [statusBanner, setStatusBanner] = useState(null);

  // Order form state
  const [pricePerCoin, setPricePerCoin] = useState('');
  const [coinQuantity, setCoinQuantity] = useState('');
  const [receivingWallet, setReceivingWallet] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);

  // Deposit form state
  const [depositAmount, setDepositAmount] = useState('');
  const [txReference, setTxReference] = useState('');
  const [receiptFile, setReceiptFile] = useState(null);
  const [submittingDeposit, setSubmittingDeposit] = useState(false);

  const tradeTotal = useMemo(() => {
    const price = parseFloat(pricePerCoin) || 0;
    const qty = parseFloat(coinQuantity) || 0;
    return price * qty;
  }, [pricePerCoin, coinQuantity]);

  const sideFee = useMemo(() => {
    return DEFAULT_FEE_USDT * FEE_RATE_SPLIT;
  }, []);

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(({ data }) => {
      if (mounted) {
        setSession(data.session ?? null);
      }
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (mounted) {
        setSession(nextSession ?? null);
      }
    });

    return () => {
      mounted = false;
      authListener?.subscription?.unsubscribe();
    };
  }, []);

  useEffect(() => {
    loadExchangeData();
  }, [session?.user?.id, selectedPair]);

  async function loadExchangeData() {
    setLoadingData(true);
    try {
      const { data: openOrders, error: ordersError } = await supabase
        .from('orders')
        .select('*')
        .eq('pair', selectedPair)
        .order('created_at', { ascending: false });

      if (!ordersError && Array.isArray(openOrders)) {
        setOrders(openOrders);
      } else {
        setOrders([]);
      }

      if (session?.user?.id) {
        const { data: userProfile } = await supabase
          .from('app_users')
          .select('*')
          .eq('id', session.user.id)
          .maybeSingle();

        if (userProfile) {
          const bal =
            Number(
              userProfile.available_balance ??
                userProfile.balance ??
                userProfile.usdt_balance ??
                0
            ) || 0;
          setAvailableBalance(bal);
        } else {
          setAvailableBalance(0);
        }

        const { data: userTrades } = await supabase
          .from('orders')
          .select('*')
          .or(`user_id.eq.${session.user.id},creator_id.eq.${session.user.id},buyer_id.eq.${session.user.id}`)
          .order('created_at', { ascending: false });

        if (Array.isArray(userTrades)) {
          setTrades(userTrades);
        } else {
          setTrades([]);
        }
      } else {
        setAvailableBalance(0);
        setTrades([]);
      }
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text: err?.message || 'Unable to load data from Supabase.',
      });
    } finally {
      setLoadingData(false);
    }
  }

  async function handleSignIn(e) {
    e.preventDefault();
    setAuthMessage('');
    if (!authEmail.trim()) return;

    const { error } = await supabase.auth.signInWithOtp({
      email: authEmail.trim(),
      options: {
        emailRedirectTo: window.location.origin,
      },
    });

    if (error) {
      setAuthMessage(error.message);
    } else {
      setAuthMessage('Sign-in link sent. Check your email inbox.');
    }
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
    setStatusBanner(null);
  }

  async function handlePostOrder(e) {
    e.preventDefault();
    if (!session?.user?.id) {
      setStatusBanner({
        type: 'error',
        text: 'Please sign in before posting an order.',
      });
      return;
    }

    const price = parseFloat(pricePerCoin);
    const qty = parseFloat(coinQuantity);

    if (!price || price <= 0 || !qty || qty <= 0 || !receivingWallet.trim()) {
      setStatusBanner({
        type: 'error',
        text: 'Enter a valid price, coin quantity, and receiving wallet address.',
      });
      return;
    }

    setSubmittingOrder(true);
    setStatusBanner(null);

    try {
      const computedTotal =
        orderSide === 'buy'
          ? Number((price * qty + sideFee).toFixed(4))
          : Number(Math.max(price * qty - sideFee, 0).toFixed(4));

      const { error } = await supabase.from('orders').insert([
        {
          user_id: session.user.id,
          creator_id: session.user.id,
          creator_name: session.user.email || '',
          type: orderSide,
          side: orderSide,
          pair: selectedPair,
          price_per_coin: price,
          price: price,
          coin_quantity: qty,
          coin_amount: qty,
          total_usdt: computedTotal,
          receiving_wallet: receivingWallet.trim(),
          status: 'OPEN',
        },
      ]);

      if (error) throw error;

      setPricePerCoin('');
      setCoinQuantity('');
      setReceivingWallet('');
      setStatusBanner({
        type: 'success',
        text: `${orderSide === 'buy' ? 'Buy' : 'Sell'} order posted to the order book.`,
      });
      await loadExchangeData();
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text: err?.message || 'Failed to post order.',
      });
    } finally {
      setSubmittingOrder(false);
    }
  }

  async function handleCopyAddress(address) {
    try {
      await navigator.clipboard.writeText(address);
      setStatusBanner({
        type: 'success',
        text: 'Wallet address copied.',
      });
    } catch {
      setStatusBanner({
        type: 'error',
        text: 'Could not copy address automatically.',
      });
    }
  }

  async function handleSubmitDeposit(e) {
    e.preventDefault();
    if (!session?.user?.id) {
      setStatusBanner({
        type: 'error',
        text: 'Please sign in before submitting a deposit.',
      });
      return;
 
