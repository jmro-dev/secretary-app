import React from 'react';
import TabButton from '../atoms/TabButton';
import TabNav from './TabNav';
import Icon from '../atoms/Icon';

const NavTabs = ({ activeTab, setActiveTab, userRole }) => {
    return (
        <TabNav className="nav-tabs--top">
            <TabButton
                isActive={activeTab === 'calendar'}
                onClick={() => setActiveTab('calendar')}
                variant="pill"
                icon={<Icon name="APPOINTMENTS" size="md" />}
            >
                Agenda
            </TabButton>
            {(userRole === 'admin' || userRole === 'secretary') && (
                <TabButton
                    isActive={activeTab === 'holidays'}
                    onClick={() => setActiveTab('holidays')}
                    variant="pill"
                    icon={<Icon name="BEACH_ACCESS" size="md" />}
                >
                    Feriados
                </TabButton>
            )}
        </TabNav>
    );
};

export default NavTabs;
