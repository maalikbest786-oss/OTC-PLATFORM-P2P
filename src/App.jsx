import React, { useEffect, useMemo, useState } from 'react';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://wobyttuvrgrzjyakvhkk.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_XM7hPwvPrridh6zqFORX0g_pq0CM6U7';
const STORAGE_BUCKET = 'deposit-proofs';
const DEPOSIT_ADDRESS = '0xD54f0CA87eCf1bd87aF4A26551dd88fB1c130f7D';
const ADMIN_EMAIL = 'wellwisher1413@gmail.com';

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

function getOrderQty(ord) {
  return Number(ord?.coin_quantity ?? ord?.coin_amount ?? 0) || 0;
}

function getOrderPrice(ord) {
  return Number(ord?.price_per_coin ?? ord?.price ?? 0) || 0;
}

export default function App() {
  const [activeTab, setActiveTab] = useState('order_book'); // 'order_book' | 'active_trades' | 'deposits' | 'admin'
  const [selectedPair, setSelectedPair] = useState(INITIAL_PAIRS[0]);
  const [orderSide, setOrderSide] = useState('buy'); // 'buy' | 'sell'
  const [session, setSession] = useState(null);
  const [authEmail, setAuthEmail] = useState('');
  const [authMessage, setAuthMessage] = useState('');

  // Balance & database state
  const [availableBalance, setAvailableBalance] = useState(0);
  const [orders, setOrders] = useState([]);
  const [trades, setTrades] = useState([]);
  const [pendingDeposits, setPendingDeposits] = useState([]);
  const [usersList, setUsersList] = useState([]);
  const [loadingData, setLoadingData] = useState(true);
  const [statusBanner, setStatusBanner] = useState(null);

  // Order form state
  const [pricePerCoin, setPricePerCoin] = useState('');
  const [coinQuantity, setCoinQuantity] = useState('');
  const [receivingWallet, setReceivingWallet] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);

  // Take / Partial Fill order modal state
  const [selectedOrderToTake, setSelectedOrderToTake] = useState(null);
  const [takeQuantity, setTakeQuantity] = useState('');
  const [takingOrder, setTakingOrder] = useState(false);

  // Deposit form state
  const [depositAmount, setDepositAmount] = useState('');
  const [txReference, setTxReference] = useState('');
  const [receiptFile, setReceiptFile] = useState(null);
  const [submittingDeposit, setSubmittingDeposit] = useState(false);

  // Admin balance edit state
  const [balanceInputs, setBalanceInputs] = useState({});
  const [updatingAdmin, setUpdatingAdmin] = useState(false);

  const isAdmin =
    Boolean(session?.user?.email) &&
    session.user.email.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase();

  const tradeTotal = useMemo(() => {
    const price = parseFloat(pricePerCoin) || 0;
    const qty = parseFloat(coinQuantity) || 0;
    return price * qty;
  }, [pricePerCoin, coinQuantity]);

  const sideFee = useMemo(() => {
    return DEFAULT_FEE_USDT * FEE_RATE_SPLIT;
  }, []);

  const takeOrderTotalUsdt = useMemo(() => {
    if (!selectedOrderToTake) return 0;
    const qty = parseFloat(takeQuantity) || 0;
    return qty * getOrderPrice(selectedOrderToTake);
  }, [selectedOrderToTake, takeQuantity]);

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
  }, [session?.user?.id, session?.user?.email, selectedPair]);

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
          .or(
            `user_id.eq.${session.user.id},creator_id.eq.${session.user.id},buyer_id.eq.${session.user.id},seller_id.eq.${session.user.id}`
          )
          .order('created_at', { ascending: false });

        if (Array.isArray(userTrades)) {
          setTrades(userTrades);
        } else {
          setTrades([]);
        }

        if (
          session?.user?.email &&
          session.user.email.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase()
        ) {
          const { data: depRows } = await supabase
            .from('deposits')
            .select('*')
            .order('created_at', { ascending: false });

          setPendingDeposits(Array.isArray(depRows) ? depRows : []);

          const { data: appUsersRows } = await supabase
            .from('app_users')
            .select('*')
            .order('created_at', { ascending: false });

          if (Array.isArray(appUsersRows)) {
            setUsersList(appUsersRows);
            const nextMap = {};
            appUsersRows.forEach((u) => {
              nextMap[u.id] = String(
                u.available_balance ?? u.balance ?? u.usdt_balance ?? 0
              );
            });
            setBalanceInputs(nextMap);
          } else {
            setUsersList([]);
          }
        } else {
          setPendingDeposits([]);
          setUsersList([]);
        }
      } else {
        setAvailableBalance(0);
        setTrades([]);
        setPendingDeposits([]);
        setUsersList([]);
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
    if (activeTab === 'admin') {
      setActiveTab('order_book');
    }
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
          buyer_id: orderSide === 'buy' ? session.user.id : null,
          buyer_name: orderSide === 'buy' ? session.user.email || '' : null,
          seller_id: orderSide === 'sell' ? session.user.id : null,
          seller_name: orderSide === 'sell' ? session.user.email || '' : null,
          type: orderSide,
          side: orderSide,
          pair: selectedPair,
          price_per_coin: price,
          price: price,
          coin_quantity: qty,
          coin_amount: qty,
          filled_quantity: 0,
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

  function openTakeOrderModal(ord) {
    const maxQty = getOrderQty(ord);
    setSelectedOrderToTake(ord);
    setTakeQuantity(maxQty > 0 ? String(maxQty) : '');
    setStatusBanner(null);
  }

  async function handleConfirmTakeOrder(e) {
    e.preventDefault();
    if (!selectedOrderToTake) return;

    if (!session?.user?.id) {
      setStatusBanner({
        type: 'error',
        text: 'Please sign in first to take an order.',
      });
      return;
    }

    const availableQty = getOrderQty(selectedOrderToTake);
    const priceVal = getOrderPrice(selectedOrderToTake);
    const requestedQty = parseFloat(takeQuantity);

    if (!requestedQty || requestedQty <= 0 || requestedQty > availableQty) {
      setStatusBanner({
        type: 'error',
        text: `Enter a valid quantity between 0 and ${availableQty}.`,
      });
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
      const takenUsdt = Number((requestedQty * priceVal).toFixed(4));
      const orderSideVal = String(
        selectedOrderToTake.type || selectedOrderToTake.side || 'buy'
      ).toLowerCase();

      const nextBuyerId =
        orderSideVal === 'buy'
          ? selectedOrderToTake.buyer_id || selectedOrderToTake.user_id || null
          : session.user.id;
      const nextSellerId =
        orderSideVal === 'sell'
          ? selectedOrderToTake.seller_id || selectedOrderToTake.user_id || null
          : session.user.id;

      const { error: updateOrderError } = await supabase
        .from('orders')
        .update({
          coin_quantity: nextQty,
          coin_amount: nextQty,
          filled_quantity: Number(
            ((Number(selectedOrderToTake.filled_quantity) || 0) + requestedQty).toFixed(6)
          ),
          total_usdt: nextTotalUsdt,
          status: nextStatus,
          buyer_id: nextBuyerId,
          seller_id: nextSellerId,
        })
        .eq('id', selectedOrderToTake.id);

      if (updateOrderError) throw updateOrderError;

      // Record matched trade if trades table exists
      await supabase.from('trades').insert([
        {
          order_id: selectedOrderToTake.id,
          pair: selectedOrderToTake.pair || selectedPair,
          side: orderSideVal,
          buyer_id: nextBuyerId,
          seller_id: nextSellerId,
          price_per_coin: priceVal,
          quantity: requestedQty,
          total_usdt: takenUsdt,
          status: 'ACTIVE',
        },
      ]);

      setSelectedOrderToTake(null);
      setTakeQuantity('');
      setStatusBanner({
        type: 'success',
        text: isFullFill
          ? `Full order (${requestedQty}) accepted.`
          : `Partial quantity (${requestedQty}) accepted. Remaining: ${nextQty}.`,
      });
      await loadExchangeData();
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text: err?.message || 'Failed to accept order quantity.',
      });
    } finally {
      setTakingOrder(false);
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
    }

    const amount = parseFloat(depositAmount);
    if (!amount || amount <= 0 || !txReference.trim()) {
      setStatusBanner({
        type: 'error',
        text: 'Enter a valid USDT amount and transaction reference.',
      });
      return;
    }

    setSubmittingDeposit(true);
    setStatusBanner(null);

    try {
      let proofUrl = null;

      if (receiptFile) {
        const ext = receiptFile.name.split('.').pop()?.toLowerCase() || 'png';
        const filePath = `${session.user.id}/${Date.now()}.${ext}`;

        const { error: uploadError } = await supabase.storage
          .from(STORAGE_BUCKET)
          .upload(filePath, receiptFile, {
            contentType: receiptFile.type,
            upsert: false,
          });

        if (uploadError) throw uploadError;

        const { data: publicData } = supabase.storage
          .from(STORAGE_BUCKET)
          .getPublicUrl(filePath);

        proofUrl = publicData?.publicUrl || null;
      }

      const { error: insertError } = await supabase.from('deposits').insert([
        {
          user_id: session.user.id,
          user_email: session.user.email,
          amount_usdt: amount,
          tx_reference: txReference.trim(),
          wallet_address: DEPOSIT_ADDRESS,
          proof_url: proofUrl,
          status: 'PENDING',
        },
      ]);

      if (insertError) throw insertError;

      setDepositAmount('');
      setTxReference('');
      setReceiptFile(null);
      setStatusBanner({
        type: 'success',
        text: 'Deposit submitted for review.',
      });
      await loadExchangeData();
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text: err?.message || 'Failed to submit deposit.',
      });
    } finally {
      setSubmittingDeposit(false);
    }
  }

  async function handleAdminDepositAction(dep, nextStatus) {
    if (!isAdmin) return;
    setUpdatingAdmin(true);
    setStatusBanner(null);

    try {
      const { error: depErr } = await supabase
        .from('deposits')
        .update({ status: nextStatus })
        .eq('id', dep.id);

      if (depErr) throw depErr;

      if (nextStatus === 'APPROVED' && dep.user_id) {
        const depositAmt = Number(dep.amount_usdt) || 0;
        const { data: profile } = await supabase
          .from('app_users')
          .select('*')
          .eq('id', dep.user_id)
          .maybeSingle();

        const currentBal =
          Number(
            profile?.available_balance ?? profile?.balance ?? profile?.usdt_balance ?? 0
          ) || 0;
        const updatedBal = Number((currentBal + depositAmt).toFixed(4));

        if (profile) {
          await supabase
            .from('app_users')
            .update({
              available_balance: updatedBal,
              balance: updatedBal,
            })
            .eq('id', dep.user_id);
        } else {
          await supabase.from('app_users').insert([
            {
              id: dep.user_id,
              email: dep.user_email || '',
              available_balance: updatedBal,
              balance: updatedBal,
            },
          ]);
        }
      }

      setStatusBanner({
        type: 'success',
        text: `Deposit marked as ${nextStatus}.`,
      });
      await loadExchangeData();
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text: err?.message || 'Admin deposit action failed.',
      });
    } finally {
      setUpdatingAdmin(false);
    }
  }

  async function handleAdminSaveBalance(userId) {
    if (!isAdmin) return;
    const rawVal = parseFloat(balanceInputs[userId]);
    if (Number.isNaN(rawVal) || rawVal < 0) {
      setStatusBanner({
        type: 'error',
        text: 'Enter a valid non-negative balance.',
      });
      return;
    }

    setUpdatingAdmin(true);
    setStatusBanner(null);

    try {
      const { error } = await supabase
        .from('app_users')
        .update({
          available_balance: rawVal,
          balance: rawVal,
        })
        .eq('id', userId);

      if (error) throw error;

      setStatusBanner({
        type: 'success',
        text: 'User balance updated.',
      });
      await loadExchangeData();
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text: err?.message || 'Failed to update balance.',
      });
    } finally {
      setUpdatingAdmin(false);
    }
  }

  const baseCoin = selectedPair.split('/')[0] || 'COIN';
  const visibleOpenOrders = orders.filter(
    (ord) => String(ord.status || 'OPEN').toUpperCase() === 'OPEN' && getOrderQty(ord) > 0
  );

  return (
    <div style={styles.page}>
      <div style={styles.container}>
        <div style={styles.authBar}>
          {session?.user ? (
            <>
              <span style={styles.authEmail}>
                Signed in as {session.user.email} {isAdmin ? '· ADMIN' : ''}
              </span>
              <button type="button" onClick={handleSignOut} style={styles.secondaryBtn}>
                Sign Out
              </button>
            </>
          ) : (
            <form onSubmit={handleSignIn} style={styles.authForm}>
              <input
                type="email"
                placeholder="Enter your email to sign in"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                style={styles.inputCompact}
              />
              <button type="submit" style={styles.primaryBtnCompact}>
                Sign In
              </button>
              {authMessage && <span style={styles.helperText}>{authMessage}</span>}
            </form>
          )}
        </div>

        <header style={styles.headerCard}>
          <div style={styles.brandRow}>
            <div style={styles.logoBadge}>PX</div>
            <div>
              <h1 style={styles.title}>P2P Direct Exchange</h1>
              <div style={styles.subtitleRow}>
                <span style={styles.subtitle}>Peer-to-peer trading</span>
                <span style={styles.statusDot}>● Supabase Connected</span>
              </div>
            </div>
          </div>

          <div style={styles.balanceBox}>
            <div style={styles.balanceLabel}>AVAILABLE BALANCE</div>
            <div style={styles.balanceValue}>{availableBalance.toFixed(2)} USDT</div>
          </div>
        </header>

        <nav
          style={{
            ...styles.tabs,
            gridTemplateColumns: isAdmin ? 'repeat(4, 1fr)' : 'repeat(3, 1fr)',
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
                    Select an order to trade full or partial quantity.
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
                {INITIAL_PAIRS.map((pair) => (
                  <button
                    key={pair}
                    type="button"
                    onClick={() => {
                      setSelectedPair(pair);
                      setSelectedOrderToTake(null);
                    }}
                    style={{
                      ...styles.pairChip,
                      ...(selectedPair === pair ? styles.pairChipActive : {}),
                    }}
                  >
                    {pair}
                  </button>
                ))}
              </div>
            </div>

            {selectedOrderToTake && (
              <form onSubmit={handleConfirmTakeOrder} style={styles.takeOrderCard}>
                <div style={styles.cardHeaderRow}>
                  <div>
                    <div style={styles.kicker}>PARTIAL OR FULL FILL</div>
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
                    Cancel
                  </button>
                </div>

                <div style={styles.mutedText}>
                  Available quantity: <strong>{getOrderQty(selectedOrderToTake)}</strong> · Rate:{' '}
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

              <label style={styles.fieldGroup}>
                <span style={styles.fieldLabel}>
                  {orderSide === 'buy' ? 'Receiving coin wallet' : 'Receiving USDT / payment wallet'}
                </span>
                <input
                  type="text"
                  placeholder="Enter wallet address"
                  value={receivingWallet}
                  onChange={(e) => setReceivingWallet(e.target.value)}
                  style={styles.input}
                />
                <span style={styles.helperText}>
                  Verify recipient wallet address before posting.
                </span>
              </label>

              <div style={styles.summaryBox}>
                <div style={styles.summaryRow}>
                  <span>Trade total</span>
                  <strong>{tradeTotal.toFixed(2)} USDT</strong>
                </div>
                <div style={styles.summaryRow}>
                  <span>
                    {orderSide === 'buy' ? 'Buyer' : 'Seller'} fee (50% buyer / 50% seller)
                  </span>
                  <strong>
                    {orderSide === 'buy' ? '+' : '-'}
                    {sideFee.toFixed(4)} USDT
                  </strong>
                </div>
                <div style={styles.helperText}>
                  Current fee: {DEFAULT_FEE_USDT.toFixed(4)} USDT · SPLIT_50_50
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
                  ? `Post buy order (${baseCoin}) →`
                  : `Post sell order (${baseCoin}) →`}
              </button>
            </form>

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
                    Post a buy or sell order to see it appear in the order book.
                  </div>
                </div>
              ) : (
                <div style={styles.listStack}>
                  {visibleOpenOrders.map((ord) => {
                    const sideLabel = String(ord.type || ord.side || 'buy').toUpperCase();
                    const priceVal = getOrderPrice(ord);
                    const qtyVal = getOrderQty(ord);
                    const isOwnOrder =
                      session?.user?.id &&
                      (ord.user_id === session.user.id || ord.creator_id === session.user.id);

                    return (
                      <div key={ord.id} style={styles.orderRowCard}>
                        <div>
                          <strong>
                            {sideLabel} · {ord.pair || selectedPair}
                          </strong>
                          <div style={styles.mutedText}>
                            Price: {priceVal.toFixed(4)} USDT · Available Qty: <strong>{qtyVal}</strong>
                          </div>
                        </div>
                        <div style={styles.orderActions}>
                          <span style={styles.statusPill}>{ord.status || 'OPEN'}</span>
                          {!isOwnOrder && (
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
          </section>
        )}

        {activeTab === 'active_trades' && (
          <section style={styles.sectionStack}>
            <div style={styles.card}>
              <div style={styles.kicker}>TRADE ACTIVITY</div>
              <h2 style={styles.sectionTitle}>Active trades</h2>
              <p style={styles.mutedText}>
                Track your orders, wallet addresses, and transaction references.
              </p>
            </div>

            {!session?.user ? (
              <div style={styles.card}>
                <p style={styles.mutedText}>Sign in to view your trades.</p>
              </div>
            ) : loadingData ? (
              <div style={styles.card}>
                <p style={styles.mutedText}>Loading trades...</p>
              </div>
            ) : trades.length === 0 ? (
              <div style={styles.card}>
                <p style={styles.mutedText}>No trades found for your account yet.</p>
              </div>
            ) : (
              trades.map((tr) => {
                const walletAddr = tr.receiving_wallet || DEPOSIT_ADDRESS;
                const qtyVal = getOrderQty(tr);
                return (
                  <div key={tr.id} style={styles.card}>
                    <div style={styles.cardHeaderRow}>
                      <div>
                        <div style={styles.kicker}>
                          {String(tr.type || tr.side || 'ORDER').toUpperCase()}
                        </div>
                        <h3 style={styles.cardTitle}>{tr.pair || selectedPair}</h3>
                      </div>
                      <span style={styles.statusPill}>{tr.status || 'OPEN'}</span>
                    </div>

                    <div style={styles.twoCol}>
                      <div>
                        <div style={styles.kicker}>TRADE AMOUNT</div>
                        <strong>{Number(tr.total_usdt || 0).toFixed(2)} USDT</strong>
                      </div>
                      <div>
                        <div style={styles.kicker}>REMAINING QUANTITY</div>
                        <strong>{qtyVal.toFixed(4)}</strong>
                      </div>
                    </div>

                    <div style={styles.fieldGroup}>
                      <div style={styles.kicker}>RECEIVING WALLET</div>
                      <div style={styles.monoBox}>{walletAddr}</div>
                    </div>

                    <div style={styles.fieldGroup}>
                      <div style={styles.kicker}>TRANSACTION REFERENCE</div>
                      <div style={styles.monoBox}>{tr.tx_reference || '—'}</div>
                    </div>

                    <div style={styles.addressCard}>
                      <div style={styles.kicker}>BEP20 WALLET ADDRESS</div>
                      <div style={styles.monoText}>{DEPOSIT_ADDRESS}</div>
                      <button
                        type="button"
                        onClick={() => handleCopyAddress(DEPOSIT_ADDRESS)}
                        style={styles.secondaryBtn}
                      >
                        Copy address
                      </button>
                    </div>
                  </div>
                );
              })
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
                    Send funds only to the displayed address and submit proof.
                  </p>
                </div>
                <div style={styles.statBox}>
                  <div style={styles.kicker}>AVAILABLE BALANCE</div>
                  <div style={styles.balanceValue}>{availableBalance.toFixed(2)}</div>
                </div>
              </div>
            </div>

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
                  onClick={() => handleCopyAddress(DEPOSIT_ADDRESS)}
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

        {activeTab === 'admin' && isAdmin && (
          <section style={styles.sectionStack}>
            <div style={styles.card}>
              <div style={styles.kicker}>ADMIN CONTROL PANEL</div>
              <h2 style={styles.sectionTitle}>Admin Dashboard</h2>
              <p style={styles.mutedText}>
                Review deposit proofs, approve or reject deposits, and update user USDT balances.
              </p>
            </div>

            <div style={styles.card}>
              <div style={styles.kicker}>DEPOSIT REQUESTS</div>
              <h3 style={styles.cardTitle}>Deposits ({pendingDeposits.length})</h3>
              {pendingDeposits.length === 0 ? (
                <p style={styles.mutedText}>No deposit records found.</p>
              ) : (
                <div style={styles.listStack}>
                  {pendingDeposits.map((dep) => (
                    <div key={dep.id} style={styles.adminItemCard}>
                      <div>
                        <strong>
                          {Number(dep.amount_usdt || 0).toFixed(2)} USDT · {dep.status || 'PENDING'}
                        </strong>
                        <div style={styles.mutedText}>
                          User: {dep.user_email || dep.user_id || '—'} · Ref: {dep.tx_reference || '—'}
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
                  ))}
                </div>
              )}
            </div>

            <div style={styles.card}>
              <div style={styles.kicker}>USER BALANCES</div>
              <h3 style={styles.cardTitle}>App Users ({usersList.length})</h3>
              {usersList.length === 0 ? (
                <p style={styles.mutedText}>No profiles found in app_users.</p>
              ) : (
                <div style={styles.listStack}>
                  {usersList.map((u) => (
                    <div key={u.id} style={styles.adminItemCard}>
                      <div>
                        <strong>{u.email || u.id}</strong>
                        <div style={styles.mutedText}>ID: {u.id}</div>
                      </div>
                      <div style={styles.orderActions}>
                        <input
                          type="number"
                          step="any"
                          value={balanceInputs[u.id] ?? '0'}
                          onChange={(e) =>
                            setBalanceInputs((prev) => ({
                              ...prev,
                              [u.id]: e.target.value,
                            }))
                          }
                          style={styles.balanceInputCompact}
                        />
                        <button
                          type="button"
                          disabled={updatingAdmin}
                          onClick={() => handleAdminSaveBalance(u.id)}
                          style={styles.secondaryBtn}
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  ))}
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
    padding: '12px 8px',
    background: 'transparent',
    border: 'none',
    borderBottom: '2px solid transparent',
    color: '#94a3b8',
    fontSize: '13px',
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
    minWidth: '180px',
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
    fontSize: '13px',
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
  orderActions: {
    display: 'flex',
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
