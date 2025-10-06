import React, { useState, useEffect } from 'react';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { AgentView } from './components/AgentView';
import { AGENTS } from './constants';
import type { Agent, SubscriptionTier, UserCredentials } from './types';
import { AuthPage } from './components/AuthPage';
import { UpgradeModal } from './components/UpgradeModal';
import { useUsage } from './hooks/useUsage';
import * as pdfjsLib from 'pdfjs-dist';
import { ProfilePage } from './components/ProfilePage';
import { getUsers, saveUsers } from './components/userDb';
import { LandingPage } from './components/LandingPage';

// Set worker source for pdf.js once for the entire application
pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.worker.min.mjs`;

interface CurrentUser {
  email: string;
  firmName?: string;
  signUpDate: string;
}

// Helper to determine if the free trial is active
const isTrialActive = (user: CurrentUser | null, tier: SubscriptionTier): boolean => {
    if (!user || tier !== 'Free' || !user.signUpDate) {
        return false;
    }
    const signUpDate = new Date(user.signUpDate);
    const trialEndDate = new Date(signUpDate);
    trialEndDate.setDate(trialEndDate.getDate() + 3); // 3-day trial
    return new Date() < trialEndDate;
};

const App: React.FC = () => {
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(() => {
    try {
      let userJson = window.localStorage.getItem('mavericks-currentUser');
      if (userJson) {
        return JSON.parse(userJson);
      }
      userJson = window.sessionStorage.getItem('mavericks-currentUser');
      return userJson ? JSON.parse(userJson) : null;
    } catch {
      return null;
    }
  });

  const [appState, setAppState] = useState<'landing' | 'auth' | 'app'>('landing');
  const [initialAuthView, setInitialAuthView] = useState<'signIn' | 'signUp'>('signIn');
  
  const [selectedAgentId, setSelectedAgentId] = useState<string>(AGENTS[0].id);
  const [subscriptionTier, setSubscriptionTier] = useState<SubscriptionTier>('Free');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isUpgradeModalOpen, setIsUpgradeModalOpen] = useState(false);
  const [view, setView] = useState<'agent' | 'profile'>('agent');
  
  const isAuthenticated = !!currentUser;

  useEffect(() => {
    if (isAuthenticated) {
      setAppState('app');
    } else if(appState === 'app') {
      // If user gets logged out from the app state, go to landing
      setAppState('landing');
    }
  }, [isAuthenticated, appState]);


  const trialIsActive = isTrialActive(currentUser, subscriptionTier);
  const trialExpired = subscriptionTier === 'Free' && !trialIsActive;

  const { usage, getRemainingUses, getUsageCap, incrementUsage } = useUsage(
    currentUser ? currentUser.email : null,
    trialIsActive
  );

  const selectedAgent = AGENTS.find(agent => agent.id === selectedAgentId) || AGENTS[0];
  
  const handleLogin = (user: UserCredentials, rememberMe: boolean) => {
    try {
      const storage = rememberMe ? window.localStorage : window.sessionStorage;
      const userToStore = {
        email: user.email,
        firmName: user.firmName,
        signUpDate: user.signUpDate
      };
      storage.setItem('mavericks-currentUser', JSON.stringify(userToStore));
      setCurrentUser(userToStore);
    } catch (error) {
      console.error("Could not save user to storage", error);
      setCurrentUser(user as CurrentUser);
    }
  };

  const handleLogout = (skipConfirm = false) => {
    const doLogout = () => {
        try {
            window.sessionStorage.removeItem('mavericks-currentUser');
            window.localStorage.removeItem('mavericks-currentUser');
        } catch (error) {
            console.error("Could not remove user from storage", error);
        }
        setCurrentUser(null);
        setSubscriptionTier('Free'); // Reset tier on logout
        setView('agent'); // Reset view to default
        setAppState('landing'); // Go to landing page
    };

    if (skipConfirm) {
        doLogout();
    } else {
        if (window.confirm("Are you sure you want to sign out? Your session will be cleared.")) {
            doLogout();
        }
    }
  };
  
  const handleGoToSignIn = () => {
    setInitialAuthView('signIn');
    setAppState('auth');
  };

  const handleGoToSignUp = () => {
    setInitialAuthView('signUp');
    setAppState('auth');
  };

  const handleBackToLanding = () => {
      setAppState('landing');
  }

  const handleSelectAgent = (id: string) => {
    const agentToSelect = AGENTS.find(agent => agent.id === id);
    if (!agentToSelect) return;
    
    if (trialExpired) {
        setIsUpgradeModalOpen(true);
        return;
    }

    const remainingUses = getRemainingUses(id, subscriptionTier);
    
    if (remainingUses <= 0) {
      setIsUpgradeModalOpen(true);
    } else {
      setSelectedAgentId(id);
      setIsSidebarOpen(false); // Close sidebar on agent selection
      setView('agent'); // Ensure we are in agent view
    }
  };
  
  const handleAgentAction = (agentId: string) => {
    if (subscriptionTier === 'Pro') {
      const remaining = getRemainingUses(agentId, subscriptionTier);
      if (remaining > 0) {
        incrementUsage(agentId);
      }
    }
  }

  const handleUpgrade = (tier: SubscriptionTier) => {
    setSubscriptionTier(tier);
    setIsUpgradeModalOpen(false);
  };
  
  const handleUpdateUser = async (update: { firmName?: string; currentPassword?: string; newPassword?: string; }): Promise<{success: boolean, message: string}> => {
      if (!currentUser) {
        return { success: false, message: "No user is logged in." };
      }
      const users = await getUsers();
      const userIndex = users.findIndex(u => u.email === currentUser.email);
      if (userIndex === -1) {
        return { success: false, message: "Could not find user data." };
      }
      const userToUpdate = users[userIndex];

      if (update.newPassword) {
        if (!update.currentPassword || userToUpdate.password !== update.currentPassword) {
          return { success: false, message: "Incorrect current password." };
        }
        userToUpdate.password = update.newPassword;
      }

      if (update.firmName !== undefined) {
        userToUpdate.firmName = update.firmName;
      }
      
      users[userIndex] = userToUpdate;
      await saveUsers(users);
      
      const updatedCurrentUser: CurrentUser = { 
        email: userToUpdate.email, 
        firmName: userToUpdate.firmName,
        signUpDate: userToUpdate.signUpDate 
      };
      setCurrentUser(updatedCurrentUser);
      const rememberMe = !!window.localStorage.getItem('mavericks-currentUser');
      const storage = rememberMe ? window.localStorage : window.sessionStorage;
      storage.setItem('mavericks-currentUser', JSON.stringify(updatedCurrentUser));

      return { success: true, message: "Profile updated successfully." };
  };

  const handleDeleteUser = async (password: string): Promise<{success: boolean, message: string}> => {
      if (!currentUser) {
        return { success: false, message: "No user is logged in." };
      }
      const users = await getUsers();
      const userToDelete = users.find(u => u.email === currentUser.email);

      if (!userToDelete || userToDelete.password !== password) {
        return { success: false, message: "Incorrect password. Account not deleted." };
      }

      const updatedUsers = users.filter(u => u.email !== currentUser.email);
      await saveUsers(updatedUsers);
      
      handleLogout(true); 

      return { success: true, message: "Account deleted successfully." };
  };

  if (appState === 'landing') {
    return <LandingPage onSignInClick={handleGoToSignIn} onSignUpClick={handleGoToSignUp} />;
  }

  if (appState === 'auth') {
    return <AuthPage onLogin={handleLogin} initialView={initialAuthView} onBack={handleBackToLanding} />;
  }
  
  if (!isAuthenticated || !currentUser) {
    // This case should ideally not be hit if logic is correct, but it's a safe fallback
    return <LandingPage onSignInClick={handleGoToSignIn} onSignUpClick={handleGoToSignUp} />;
  }

  return (
    <>
      <div className="relative h-screen bg-[#0a192f] text-gray-200 font-sans md:flex">
        <Sidebar 
          agents={AGENTS}
          selectedAgentId={selectedAgentId}
          onSelectAgent={handleSelectAgent}
          isOpen={isSidebarOpen}
          onClose={() => setIsSidebarOpen(false)}
          subscriptionTier={subscriptionTier}
          usage={usage}
          getUsageCap={getUsageCap}
        />
        <div className="flex-1 flex flex-col overflow-y-auto">
          <Header 
            subscriptionTier={subscriptionTier}
            onUpgradeClick={() => setIsUpgradeModalOpen(true)}
            onLogout={handleLogout} 
            onMenuClick={() => setIsSidebarOpen(true)}
            onProfileClick={() => setView('profile')}
            currentUserEmail={currentUser.email}
            firmName={currentUser.firmName}
          />
          <main className="flex-1 p-4 md:p-8">
            {view === 'agent' ? (
                 <AgentView 
                    key={`${currentUser.email}-${selectedAgent.id}`}
                    agent={selectedAgent} 
                    subscriptionTier={subscriptionTier}
                    onAction={() => handleAgentAction(selectedAgent.id)}
                    currentUser={currentUser.email}
                  />
            ) : (
                <ProfilePage
                    currentUser={currentUser}
                    onUpdateUser={handleUpdateUser}
                    onDeleteUser={handleDeleteUser}
                    onBack={() => setView('agent')}
                />
            )}
          </main>
        </div>
      </div>
      <UpgradeModal
        isOpen={isUpgradeModalOpen}
        onClose={() => setIsUpgradeModalOpen(false)}
        onUpgrade={handleUpgrade}
        currentTier={subscriptionTier}
        isTrialExpired={trialExpired}
      />
    </>
  );
};

export default App;