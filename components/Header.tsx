
import React, { useState, useRef, useEffect } from 'react';
import type { SubscriptionTier } from '../types';
import { LogoutIcon, MenuIcon, UserCircleIcon } from './IconComponents';

interface HeaderProps {
    subscriptionTier: SubscriptionTier;
    onUpgradeClick: () => void;
    onLogout: () => void;
    onMenuClick: () => void;
    onProfileClick: () => void;
    currentUserEmail: string | null;
    firmName?: string | null;
}

export const Header: React.FC<HeaderProps> = ({ subscriptionTier, onUpgradeClick, onLogout, onMenuClick, onProfileClick, currentUserEmail, firmName }) => {
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const tierDisplayNames: Record<SubscriptionTier, string> = {
    Free: 'Free Plan',
    Pro: 'Pro Plan',
    Max: 'Max Plan',
    Team: 'Team Plan',
  };
  
  const getInitials = (email: string | null): string => {
    if (!email) return '..';
    const parts = email.split('@')[0].split(/[._-]/);
    return parts.map(p => p.charAt(0)).slice(0, 2).join('').toUpperCase();
  }

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);


  return (
    <header className="h-20 flex-shrink-0 flex items-center justify-between px-4 sm:px-8 border-b border-gray-700/50 bg-[#0a192f]">
      <div className="flex items-center space-x-4">
        <button onClick={onMenuClick} className="md:hidden text-gray-400 hover:text-white transition-colors" title="Open menu">
          <MenuIcon className="w-6 h-6" />
        </button>
      </div>
      <div className="flex items-center space-x-2 sm:space-x-4">
         <div className="text-right">
            <p className="font-semibold text-white truncate max-w-[200px]" title={currentUserEmail ?? ''}>{firmName || currentUserEmail}</p>
            <button onClick={onUpgradeClick} className="text-xs text-yellow-400 font-medium hover:underline transition-colors">
              {tierDisplayNames[subscriptionTier]}
            </button>
         </div>
        <div className="relative" ref={dropdownRef}>
            <button onClick={() => setIsDropdownOpen(prev => !prev)} className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-gray-700 flex items-center justify-center flex-shrink-0 cursor-pointer hover:ring-2 hover:ring-yellow-400 transition-all">
                <span className="text-base sm:text-lg font-bold text-yellow-400">{getInitials(currentUserEmail)}</span>
            </button>
            {isDropdownOpen && (
                <div className="absolute right-0 mt-2 w-48 bg-[#112240] border border-gray-700/50 rounded-md shadow-lg z-50 animate-fade-in-fast">
                    <ul className="py-1">
                        <li>
                            <button onClick={() => { onProfileClick(); setIsDropdownOpen(false); }} className="w-full text-left flex items-center px-4 py-2 text-sm text-gray-300 hover:bg-gray-700/50">
                                <UserCircleIcon className="w-5 h-5 mr-3" />
                                Profile
                            </button>
                        </li>
                         <li>
                            <button onClick={onLogout} className="w-full text-left flex items-center px-4 py-2 text-sm text-gray-300 hover:bg-gray-700/50">
                                <LogoutIcon className="w-5 h-5 mr-3" />
                                Sign Out
                            </button>
                        </li>
                    </ul>
                </div>
            )}
        </div>
      </div>
    </header>
  );
};