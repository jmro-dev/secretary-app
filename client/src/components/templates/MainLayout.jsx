import React from 'react';
import Sidebar from '../organisms/Sidebar';
import ReviewNudge from '../molecules/ReviewNudge';
import './MainLayout.css';

const MainLayout = ({ children, wide = false }) => {
    return (
        <div className="app-layout">
            <Sidebar />
            <main className={`main-content ${wide ? 'dashboard-wide' : ''}`}>
                {children}
            </main>
            <ReviewNudge />
        </div>
    );
};

export default MainLayout;
