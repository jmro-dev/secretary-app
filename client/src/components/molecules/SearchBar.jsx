import React from 'react';
import './SearchBar.css';
import Icon from '../atoms/Icon';

/**
 * SearchBar molecule.
 * Generic search input with icon.
 */
const SearchBar = ({ value, onChange, placeholder, className = '' }) => {
    return (
        <div className={`search-box ${className}`}>
            <div className="search-box__wrapper">
                <span className="search-box__icon"><Icon name="SEARCH" size="lg" /></span>
                <input
                    type="text"
                    placeholder={placeholder || "Buscar..."}
                    className="search-box__input"
                    value={value}
                    onChange={onChange}
                />
            </div>
        </div>
    );
};

export default SearchBar;
