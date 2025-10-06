import React, { useState } from 'react';
import type { UserCredentials } from '../types';

interface ProfilePageProps {
  currentUser: { email: string; firmName?: string };
  onUpdateUser: (update: { firmName?: string; currentPassword?: string; newPassword?: string; }) => Promise<{success: boolean, message: string}>;
  onDeleteUser: (password: string) => Promise<{success: boolean, message: string}>;
  onBack: () => void;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({ currentUser, onUpdateUser, onDeleteUser, onBack }) => {
    const [firmName, setFirmName] = useState(currentUser.firmName || '');
    const [currentPassword, setCurrentPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmNewPassword, setConfirmNewPassword] = useState('');
    const [deletePassword, setDeletePassword] = useState('');

    const [infoMessage, setInfoMessage] = useState<{ text: string, type: 'success' | 'error' } | null>(null);
    const [securityMessage, setSecurityMessage] = useState<{ text: string, type: 'success' | 'error' } | null>(null);
    const [deleteMessage, setDeleteMessage] = useState<{ text: string, type: 'success' | 'error' } | null>(null);
    
    const [isDeleting, setIsDeleting] = useState(false);


    const handleInfoUpdate = async (e: React.FormEvent) => {
        e.preventDefault();
        setInfoMessage(null);
        const result = await onUpdateUser({ firmName });
        setInfoMessage({ text: result.message, type: result.success ? 'success' : 'error' });
    };

    const handleSecurityUpdate = async (e: React.FormEvent) => {
        e.preventDefault();
        setSecurityMessage(null);
        if (newPassword !== confirmNewPassword) {
            setSecurityMessage({ text: "New passwords do not match.", type: 'error' });
            return;
        }
        if (!currentPassword || !newPassword) {
            setSecurityMessage({ text: "All password fields are required.", type: 'error' });
            return;
        }
        const result = await onUpdateUser({ currentPassword, newPassword });
        setSecurityMessage({ text: result.message, type: result.success ? 'success' : 'error' });
        if (result.success) {
            setCurrentPassword('');
            setNewPassword('');
            setConfirmNewPassword('');
        }
    };

    const handleDeleteAccount = async (e: React.FormEvent) => {
        e.preventDefault();
        setDeleteMessage(null);
        
        if (!deletePassword) {
            setDeleteMessage({ text: "Password is required to delete your account.", type: 'error' });
            return;
        }

        if (window.confirm("ARE YOU ABSOLUTELY SURE?\n\nThis action is irreversible and will permanently delete your account and all associated local data (cases, templates, reports, etc.).")) {
            const result = await onDeleteUser(deletePassword);
            // If deletion fails, we show the message. If successful, user is logged out and component unmounts.
            if (!result.success) {
                setDeleteMessage({ text: result.message, type: 'error' });
            }
        }
    };

    return (
        <div className="h-full flex flex-col animate-fade-in">
            <div className="mb-6 flex items-center justify-between">
                <div>
                    <h1 className="text-4xl font-bold text-white tracking-tight">My Profile</h1>
                    <p className="text-gray-400 mt-2 max-w-3xl">Manage your account settings and personal information.</p>
                </div>
                <button onClick={onBack} className="bg-gray-700 hover:bg-gray-600 text-white font-semibold py-2 px-4 rounded-lg transition-colors">
                    &larr; Back to Agents
                </button>
            </div>
            <div className="flex-1 overflow-y-auto pr-4 space-y-8">
                {/* Account Information */}
                <div className="p-6 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl">
                    <h3 className="text-xl font-bold text-white mb-4">Account Information</h3>
                    <form onSubmit={handleInfoUpdate} className="space-y-4">
                        <div>
                            <label className="block text-sm font-semibold text-gray-400 mb-1">Email Address</label>
                            <input type="email" value={currentUser.email} readOnly disabled className="w-full bg-gray-800 text-gray-400 p-3 rounded-lg border border-gray-600 cursor-not-allowed"/>
                        </div>
                        <div>
                            <label htmlFor="firmName" className="block text-sm font-semibold text-gray-400 mb-1">Firm or Counsel's Name</label>
                            <input id="firmName" type="text" value={firmName} onChange={e => setFirmName(e.target.value)} className="w-full bg-gray-800 text-white p-3 rounded-lg focus:ring-2 focus:ring-yellow-400 outline-none border border-gray-600"/>
                        </div>
                        {infoMessage && <p className={`text-sm ${infoMessage.type === 'success' ? 'text-green-400' : 'text-red-400'}`}>{infoMessage.text}</p>}
                        <div className="text-right">
                             <button type="submit" className="bg-yellow-400 text-gray-900 font-bold py-2 px-6 rounded-lg hover:bg-yellow-300">Save Changes</button>
                        </div>
                    </form>
                </div>

                 {/* Security */}
                <div className="p-6 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl">
                    <h3 className="text-xl font-bold text-white mb-4">Security</h3>
                    <form onSubmit={handleSecurityUpdate} className="space-y-4">
                        <div>
                            <label htmlFor="currentPassword"  className="block text-sm font-semibold text-gray-400 mb-1">Current Password</label>
                            <input id="currentPassword" type="password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} className="w-full bg-gray-800 text-white p-3 rounded-lg focus:ring-2 focus:ring-yellow-400 outline-none border border-gray-600"/>
                        </div>
                        <div>
                            <label htmlFor="newPassword"  className="block text-sm font-semibold text-gray-400 mb-1">New Password</label>
                            <input id="newPassword" type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} className="w-full bg-gray-800 text-white p-3 rounded-lg focus:ring-2 focus:ring-yellow-400 outline-none border border-gray-600"/>
                        </div>
                        <div>
                            <label htmlFor="confirmNewPassword"  className="block text-sm font-semibold text-gray-400 mb-1">Confirm New Password</label>
                            <input id="confirmNewPassword" type="password" value={confirmNewPassword} onChange={e => setConfirmNewPassword(e.target.value)} className="w-full bg-gray-800 text-white p-3 rounded-lg focus:ring-2 focus:ring-yellow-400 outline-none border border-gray-600"/>
                        </div>
                         {securityMessage && <p className={`text-sm ${securityMessage.type === 'success' ? 'text-green-400' : 'text-red-400'}`}>{securityMessage.text}</p>}
                        <div className="text-right">
                             <button type="submit" className="bg-yellow-400 text-gray-900 font-bold py-2 px-6 rounded-lg hover:bg-yellow-300">Update Password</button>
                        </div>
                    </form>
                </div>

                 {/* Danger Zone */}
                <div className="p-6 bg-red-900/20 rounded-xl border border-red-500/50 shadow-2xl">
                    <h3 className="text-xl font-bold text-red-400 mb-2">Danger Zone</h3>
                    <p className="text-sm text-red-300/80 mb-4">Deleting your account is permanent. All your locally stored data, including case files, templates, and reports, will be lost forever.</p>
                     <button onClick={() => setIsDeleting(true)} disabled={isDeleting} className="bg-red-600 text-white font-bold py-2 px-6 rounded-lg hover:bg-red-500 disabled:bg-gray-600">
                        Delete My Account
                    </button>
                    {isDeleting && (
                         <form onSubmit={handleDeleteAccount} className="mt-4 p-4 bg-gray-800/50 rounded-lg space-y-3 animate-fade-in-fast">
                             <label htmlFor="deletePassword"  className="block text-sm font-semibold text-white">Enter your password to confirm:</label>
                             <input id="deletePassword" type="password" value={deletePassword} onChange={e => setDeletePassword(e.target.value)} className="w-full bg-gray-900 text-white p-3 rounded-lg focus:ring-2 focus:ring-red-500 outline-none border border-gray-600"/>
                            {deleteMessage && <p className={`text-sm ${deleteMessage.type === 'success' ? 'text-green-400' : 'text-red-400'}`}>{deleteMessage.text}</p>}
                            <div className="flex justify-end space-x-2">
                                <button type="button" onClick={() => {setIsDeleting(false); setDeleteMessage(null);}} className="bg-gray-600 text-white font-semibold py-2 px-4 rounded-lg hover:bg-gray-500">Cancel</button>
                                <button type="submit" className="bg-red-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-red-500">Confirm Deletion</button>
                            </div>
                         </form>
                    )}
                </div>
            </div>
        </div>
    );
};
