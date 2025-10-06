import React, { useState } from 'react';
import type { SubscriptionTier } from '../types';
import { CloseIcon, CheckCircleIcon } from './IconComponents';

interface UpgradeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUpgrade: (tier: SubscriptionTier) => void;
  currentTier: SubscriptionTier;
  isTrialExpired: boolean;
}

type View = 'plans' | 'payment' | 'success';
type BillingCycle = 'monthly' | 'yearly';

// FIX: Simplify the type definition for plansData to be consistent across all tiers,
// ensuring the optional 'isPopular' property is available on every plan type.
const plansData: Record<SubscriptionTier, {
    name: string;
    price: { monthly: string; yearly: string; };
    features: string[];
    isPopular?: boolean;
}> = {
    Free: {
        name: 'Free Trial',
        price: { monthly: '$0', yearly: '$0' },
        features: ['3-day trial period', 'Complete access to all features', 'Unlimited agent usage', 'No credit card required'],
    },
    Pro: {
        name: 'Pro',
        price: { monthly: '$23', yearly: '$253' },
        features: ['30 uses/month per agent', 'Up to 2 devices', 'Email/chat support', 'Discounted future add-ons'],
    },
    Max: {
        name: 'Max',
        price: { monthly: '$67', yearly: '$737' },
        features: ['Unlimited usage', 'Up to 2 devices', 'Priority support & training', 'Early access to new features'],
        isPopular: true,
    },
    Team: {
        name: 'Team',
        price: { monthly: '$140', yearly: '$1540' },
        features: ['For teams of 3-10 users', 'Unlimited usage for all agents', 'Up to 20 devices total', 'Dedicated account manager'],
    }
};


export const UpgradeModal: React.FC<UpgradeModalProps> = ({ isOpen, onClose, onUpgrade, currentTier, isTrialExpired }) => {
  const [view, setView] = useState<View>('plans');
  const [selectedTier, setSelectedTier] = useState<SubscriptionTier | null>(null);
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const [isProcessing, setIsProcessing] = useState(false);

  const handleSelectPlan = (tier: SubscriptionTier) => {
    setSelectedTier(tier);
    setView('payment');
  };
  
  const handlePaymentSubmit = () => {
    if (!selectedTier) return;
    setIsProcessing(true);
    setTimeout(() => {
        setIsProcessing(false);
        setView('success');
    }, 2500); // Simulate network request to Flutterwave
  };

  const handleFinish = () => {
    if (selectedTier) {
        onUpgrade(selectedTier);
    }
    // Reset state for next time modal opens
    setTimeout(() => {
        setView('plans');
        setSelectedTier(null);
        onClose();
    }, 300); // allow for closing animation
  }

  if (!isOpen) {
    return null;
  }

  const handleClose = () => {
    setView('plans');
    setSelectedTier(null);
    onClose();
  }

  return (
    <div 
        className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4"
        onClick={handleClose}
    >
      <div 
        className="bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl w-full max-w-6xl text-white transform transition-all duration-300 ease-in-out max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-6 relative">
          <button onClick={view === 'success' ? handleFinish : handleClose} className="absolute top-4 right-4 text-gray-400 hover:text-white">
            <CloseIcon className="w-6 h-6" />
          </button>
          
          {view === 'plans' && (
             <div>
                <h2 className="text-3xl font-bold text-center mb-2">Upgrade Your Plan</h2>
                <p className="text-center text-gray-400 mb-6">
                    {isTrialExpired ? 'Your free trial has ended. Please upgrade to continue.' : 'Unlock more powerful features to streamline your legal work.'}
                </p>

                <div className="flex justify-center items-center space-x-2 mb-8">
                    <button onClick={() => setBillingCycle('monthly')} className={`px-4 py-2 rounded-md font-semibold text-sm transition-colors ${billingCycle === 'monthly' ? 'bg-yellow-400 text-gray-900' : 'bg-gray-700 text-white hover:bg-gray-600'}`}>Monthly</button>
                    <div className="relative">
                        <button onClick={() => setBillingCycle('yearly')} className={`px-4 py-2 rounded-md font-semibold text-sm transition-colors ${billingCycle === 'yearly' ? 'bg-yellow-400 text-gray-900' : 'bg-gray-700 text-white hover:bg-gray-600'}`}>Yearly</button>
                        <span className="absolute -top-2 -right-3 bg-green-500 text-white text-xs font-bold px-2 py-0.5 rounded-full transform rotate-[15deg] pointer-events-none">SAVE 1 MONTH</span>
                    </div>
                </div>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
                    {(Object.keys(plansData) as SubscriptionTier[]).map(tierKey => {
                        const plan = plansData[tierKey];
                        const isCurrent = tierKey === currentTier;
                        const isFreePlan = tierKey === 'Free';

                        return (
                             <div key={plan.name} className={`p-6 rounded-lg border-2 relative flex flex-col ${isCurrent && !isTrialExpired ? 'border-yellow-400 bg-gray-800/50' : plan.isPopular ? 'border-yellow-400' : 'border-gray-700 bg-gray-800/20'}`}>
                                {plan.isPopular && <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-yellow-400 text-gray-900 text-xs font-bold px-3 py-1 rounded-full">MOST POPULAR</div>}
                                <div className="flex-grow">
                                    <h3 className="text-2xl font-semibold text-yellow-400">{plan.name}</h3>
                                    <p className="text-4xl font-bold my-4">
                                        {plan.price[billingCycle]}
                                        {!isFreePlan && <span className="text-lg font-normal text-gray-400">/{billingCycle === 'monthly' ? 'mo' : 'yr'}</span>}
                                        {isFreePlan && <span className="text-lg font-normal text-gray-400">/ 3 days</span>}
                                    </p>
                                    <ul className="space-y-2 text-sm text-gray-300">
                                        {plan.features.map(f => <li key={f} className="flex items-start"><CheckCircleIcon className="w-5 h-5 mr-2 text-green-400 flex-shrink-0 mt-0.5"/><span>{f}</span></li>)}
                                    </ul>
                                </div>
                                <button
                                    onClick={() => handleSelectPlan(tierKey)}
                                    disabled={isCurrent || (isFreePlan && isTrialExpired)}
                                    className="w-full mt-6 py-3 font-bold rounded-lg transition-colors disabled:bg-gray-600 disabled:cursor-not-allowed bg-yellow-400 text-gray-900 hover:bg-yellow-300"
                                >
                                    {isCurrent && !isTrialExpired ? 'Current Plan' : (isFreePlan && isTrialExpired) ? 'Trial Expired' : isFreePlan ? 'Start Free Trial' : 'Choose Plan'}
                                </button>
                            </div>
                        )
                    })}
                </div>
            </div>
          )}

          {view === 'payment' && selectedTier && (
            <div className="max-w-md mx-auto text-center">
                <h2 className="text-3xl font-bold">Complete Your Upgrade</h2>
                <p className="text-gray-400 my-4">You are upgrading to the <span className="font-bold text-yellow-400">{selectedTier}</span> plan for <span className="font-bold text-white">{plansData[selectedTier].price[billingCycle]}/{billingCycle === 'monthly' ? 'month' : 'year'}</span>.</p>
                <div className="bg-gray-800/50 p-6 rounded-lg border border-gray-700">
                    <p className="text-sm text-gray-300 mb-4">You will be redirected to Flutterwave's secure checkout to complete your payment. API keys are handled securely on our backend and are not required here.</p>
                    <button onClick={handlePaymentSubmit} disabled={isProcessing} className="w-full py-3 font-bold rounded-lg transition-colors bg-orange-500 text-white hover:bg-orange-400 disabled:bg-gray-600 flex items-center justify-center">
                        {isProcessing ? (
                            <>
                                <svg className="animate-spin -ml-1 mr-3 h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                                Processing...
                            </>
                        ) : (
                            `Pay with Flutterwave`
                        )}
                    </button>
                </div>
                 <button type="button" onClick={() => setView('plans')} className="w-full text-center text-sm text-gray-400 hover:text-white mt-4">
                        Back to plans
                </button>
            </div>
          )}

          {view === 'success' && selectedTier && (
            <div className="text-center py-12">
                <CheckCircleIcon className="w-16 h-16 text-green-400 mx-auto mb-4"/>
                <h2 className="text-3xl font-bold">Upgrade Successful!</h2>
                <p className="text-gray-300 mt-2">Welcome to the <span className="font-bold text-yellow-400">{selectedTier}</span> plan. You now have access to all its features.</p>
                <button onClick={handleFinish} className="mt-8 bg-yellow-400 text-gray-900 font-bold py-3 px-8 rounded-lg hover:bg-yellow-300 transition-colors">
                    Start Exploring
                </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};