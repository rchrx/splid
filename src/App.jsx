import { memberHasHistory } from './utils/debtSimplification';
import React, { useState, useCallback } from 'react';
import { useSplitwise } from './hooks/useSplitwise';
import { useTheme } from './hooks/useTheme';
import { Navbar } from './components/Navbar';
import { WelcomeState } from './components/WelcomeState';
import { GroupHeader } from './components/GroupHeader';
import { SettlementHub } from './components/SettlementHub';
import { MembersList } from './components/MembersList';
import { ExpenseList } from './components/ExpenseList';
import { AnalyticsSection } from './components/AnalyticsSection';
import { AddExpenseModal } from './components/AddExpenseModal';
import { SettleUpModal } from './components/SettleUpModal';
import { GroupModal } from './components/GroupModal';
import { SettlementHistoryDrawer } from './components/SettlementHistoryDrawer';
import { Footer } from './components/Footer';
import { Toast } from './components/Toast';
import { exportGroupReportPDF } from './utils/exportGroupPdf';
import { copyToClipboard } from './utils/receipt';
import { formatCurrency } from './utils/currency';

export function App() {
  const { theme, toggleTheme } = useTheme();
  const splitState = useSplitwise();

  // Modals state
  const [addExpenseModalOpen, setAddExpenseModalOpen] = useState(false);
  const [settleUpModalOpen, setSettleUpModalOpen] = useState(false);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [selectedDebtForSettlement, setSelectedDebtForSettlement] = useState(null);

  // Toast notifications
  const [toasts, setToasts] = useState([]);
  const addToast = useCallback((message, type = 'success', title = '') => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;
    setToasts((prev) => [...prev, { id, message, type, title }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Quick Settle Action from a Debt card
  const handleSettleDebtCard = (debt) => {
    setSelectedDebtForSettlement(debt);
    setSettleUpModalOpen(true);
  };

  const handleOpenGeneralSettleUp = () => {
    if (splitState.ledgerError) return addToast(splitState.ledgerError, 'error');
    setSelectedDebtForSettlement(null);
    setSettleUpModalOpen(true);
  };

  // PDF Export
  const handleExportPDF = () => {
    if (splitState.ledgerError) return addToast(splitState.ledgerError, 'error');
    if (!splitState.activeGroup) return;
    try {
      exportGroupReportPDF({
        group: splitState.activeGroup,
        balances: splitState.balances,
        simplifiedDebts: splitState.simplifiedDebts,
        currency: splitState.currency,
      });
      addToast('Group expense statement PDF downloaded!', 'success');
    } catch (err) {
      console.error(err);
      addToast('Failed to generate PDF', 'error');
    }
  };

  // WhatsApp / Clipboard Summary Share
  const handleShareSummary = async () => {
    if (splitState.ledgerError) return addToast(splitState.ledgerError, 'error');
    const grp = splitState.activeGroup;
    if (!grp) return;

    let text = `🧾 *Splid Group Summary: ${grp.name}*\n`;
    text += `━━━━━━━━━━━━━━━━━━━━━\n`;
    text += `💰 *Total Group Spending:* ${formatCurrency(splitState.totalSpending, splitState.currency)}\n`;
    text += `👥 *Members:* ${grp.members.map((m) => m.name).join(', ')}\n\n`;

    if (splitState.simplifiedDebts.length === 0) {
      text += `✨ *All balances are settled up! Zero debts remaining.*\n`;
    } else {
      text += `⚡ *WHO PAYS WHOM (Simplified Debts):*\n`;
      splitState.simplifiedDebts.forEach((d, idx) => {
        text += `${idx + 1}. *${d.fromName}* pays *${d.toName}*: ${formatCurrency(d.amount, splitState.currency)}\n`;
      });
    }

    text += `━━━━━━━━━━━━━━━━━━━━━\n`;
    text += `📊 *Member Net Balances:*\n`;
    splitState.balances.forEach((m) => {
      if (m.net > 0) {
        text += `• ${m.name}: +${formatCurrency(m.net, splitState.currency)} (gets back)\n`;
      } else if (m.net < 0) {
        text += `• ${m.name}: -${formatCurrency(Math.abs(m.net), splitState.currency)} (owes)\n`;
      } else {
        text += `• ${m.name}: Settled\n`;
      }
    });

    text += `\n🚀 Calculated smoothly with Splid`;

    await copyToClipboard(text);
    addToast('Group summary copied to clipboard for WhatsApp!', 'success');
  };

  const hasGroups = splitState.groups.length > 0 && splitState.activeGroup;

  return (
    <div className="min-h-screen bg-[#ebf0f6] dark:bg-[#272f40] text-slate-800 dark:text-slate-100 selection:bg-teal-500/25 selection:text-teal-700 dark:selection:text-teal-300 relative transition-colors duration-300">
      {/* Directional ambient lighting matching Splid logo palette */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none -z-10">
        <div className="absolute -top-32 -left-32 w-96 h-96 bg-teal-500/10 dark:bg-teal-500/15 blur-[130px] rounded-full" />
        <div className="absolute top-1/3 -right-32 w-96 h-96 bg-cyan-400/10 dark:bg-cyan-500/15 blur-[130px] rounded-full" />
        <div className="absolute -bottom-32 left-1/3 w-96 h-96 bg-[#f07864]/10 dark:bg-[#f07864]/15 blur-[140px] rounded-full" />
      </div>

      {/* Floating Neumorphic Navigation */}
      <Navbar
        theme={theme}
        toggleTheme={toggleTheme}
        groups={splitState.groups}
        activeGroupId={splitState.activeGroupId}
        onSelectGroup={splitState.selectGroup}
        onOpenNewGroupModal={() => setGroupModalOpen(true)}
        onOpenAddExpenseModal={() => setAddExpenseModalOpen(true)}
      />

      <main>
        {hasGroups ? (
          <>
            {/* Group Header & Overview Stats */}
            <GroupHeader
              group={splitState.activeGroup}
              ledgerError={splitState.ledgerError}
              totalSpending={splitState.totalSpending}
              totalSettled={splitState.totalSettled}
              simplifiedDebts={splitState.simplifiedDebts}
              currency={splitState.currency}
              onOpenAddExpense={() => setAddExpenseModalOpen(true)}
              onOpenSettleUp={handleOpenGeneralSettleUp}
              onExportPDF={handleExportPDF}
              onShareWhatsApp={handleShareSummary}
              onDeleteGroup={splitState.deleteGroup}
            />

            {/* 1. Who Pays Whom (Simplified Settlements) */}
            {splitState.ledgerError ? (
              <div role="alert" className="max-w-7xl mx-auto p-5 text-amber-700 dark:text-amber-300">
                <strong>Balances unavailable. </strong>{splitState.ledgerError}
                <p>Review the expense and payment history. Correct invalid entries before settling or sharing.</p>
              </div>
            ) : (
              <SettlementHub
                simplifiedDebts={splitState.simplifiedDebts}
                currency={splitState.currency}
                onSettleDebt={handleSettleDebtCard}
                onNotify={addToast}
              />
            )}

            {/* 2. Group Members & Net Balances */}
            <MembersList
              members={splitState.activeGroup?.members || []}
              balances={splitState.balances}
              currency={splitState.currency}
              onAddMember={splitState.addMember}
              onRemoveMember={(id) => {
                if (memberHasHistory(splitState.activeGroup, id)) {
                  return addToast('This member has expense or payment history and cannot be removed.', 'error');
                }
                splitState.removeMember(id);
              }}
              onNotify={addToast}
            />

            {/* 3. Expense History Timeline Feed */}
            <ExpenseList
              expenses={splitState.activeGroup?.expenses || []}
              members={splitState.activeGroup?.members || []}
              currency={splitState.currency}
              onDeleteExpense={splitState.deleteExpense}
              onOpenAddExpense={() => setAddExpenseModalOpen(true)}
              onNotify={addToast}
            />

            {/* 4. Category & Contribution Analytics */}
            <AnalyticsSection
              group={splitState.activeGroup}
              categoryBreakdown={splitState.categoryBreakdown}
              balances={splitState.balances}
              currency={splitState.currency}
            />
          </>
        ) : (
          <WelcomeState
            onCreateGroup={(groupData) => {
              splitState.createGroup(groupData);
              addToast(`Group "${groupData.name}" created!`, 'success');
            }}
          />
        )}
      </main>

      {/* Footer */}
      <Footer />

      {/* MODALS */}
      {/* Add Expense Modal */}
      <AddExpenseModal
        isOpen={addExpenseModalOpen}
        onClose={() => setAddExpenseModalOpen(false)}
        members={splitState.activeGroup?.members || []}
        currency={splitState.currency}
        onAddExpense={splitState.addExpense}
        onNotify={addToast}
      />

      {/* Settle Up Modal */}
      <SettleUpModal
        isOpen={settleUpModalOpen}
        onClose={() => {
          setSettleUpModalOpen(false);
          setSelectedDebtForSettlement(null);
        }}
        members={splitState.activeGroup?.members || []}
        initialDebt={selectedDebtForSettlement}
        currency={splitState.currency}
        onRecordSettlement={splitState.recordSettlement}
        onNotify={addToast}
      />

      {/* Create Group Modal */}
      <GroupModal
        isOpen={groupModalOpen}
        onClose={() => setGroupModalOpen(false)}
        onCreateGroup={splitState.createGroup}
        onNotify={addToast}
      />

      {/* Recorded Settlement Payments History Drawer */}
      <SettlementHistoryDrawer
        isOpen={historyDrawerOpen}
        onClose={() => setHistoryDrawerOpen(false)}
        settlements={splitState.activeGroup?.settlements || []}
        members={splitState.activeGroup?.members || []}
        currency={splitState.currency}
        onDeleteSettlement={splitState.deleteSettlement}
        onNotify={addToast}
      />

      {/* Toast Notifications */}
      <Toast toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default App;
