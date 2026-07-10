import { useEffect, useRef, useState } from 'react';
import { Globe, AlertTriangle, CheckCircle, AlertCircle, Search, BarChart2, Menu, ChevronLeft } from 'lucide-react';
import { supabase } from '../lib/supabase';

const COUNTRY_DATA = [
  { iso: 'NOR', name: 'Norway', lat: 60.5, lng: 8.5, physicians: 48.9, uhc: 88, beds: 35, score: 95, region: 'Western Europe' },
  { iso: 'AUT', name: 'Austria', lat: 47.5, lng: 14.5, physicians: 52.2, uhc: 88, beds: 72, score: 94, region: 'Western Europe' },
  { iso: 'CHE', name: 'Switzerland', lat: 46.8, lng: 8.2, physicians: 43.1, uhc: 88, beds: 45, score: 95, region: 'Western Europe' },
  { iso: 'SWE', name: 'Sweden', lat: 60.1, lng: 18.6, physicians: 39.7, uhc: 88, beds: 21, score: 94, region: 'Western Europe' },
  { iso: 'DEU', name: 'Germany', lat: 51.2, lng: 10.4, physicians: 42.1, uhc: 86, beds: 80, score: 94, region: 'Western Europe' },
  { iso: 'FRA', name: 'France', lat: 46.2, lng: 2.2, physicians: 32.3, uhc: 88, beds: 58, score: 93, region: 'Western Europe' },
  { iso: 'NLD', name: 'Netherlands', lat: 52.1, lng: 5.3, physicians: 36.5, uhc: 88, beds: 32, score: 93, region: 'Western Europe' },
  { iso: 'AUS', name: 'Australia', lat: -25.3, lng: 133.8, physicians: 36.8, uhc: 87, beds: 38, score: 93, region: 'Oceania' },
  { iso: 'BEL', name: 'Belgium', lat: 50.5, lng: 4.5, physicians: 31.5, uhc: 88, beds: 52, score: 92, region: 'Western Europe' },
  { iso: 'ITA', name: 'Italy', lat: 41.9, lng: 12.6, physicians: 39.8, uhc: 87, beds: 31, score: 91, region: 'Western Europe' },
  { iso: 'ESP', name: 'Spain', lat: 40.5, lng: -3.7, physicians: 40.4, uhc: 87, beds: 29, score: 92, region: 'Western Europe' },
  { iso: 'PRT', name: 'Portugal', lat: 39.4, lng: -8.2, physicians: 51.6, uhc: 87, beds: 34, score: 92, region: 'Western Europe' },
  { iso: 'JPN', name: 'Japan', lat: 36.2, lng: 138.3, physicians: 24.8, uhc: 88, beds: 130, score: 92, region: 'East Asia' },
  { iso: 'GBR', name: 'United Kingdom', lat: 55.4, lng: -3.4, physicians: 30.0, uhc: 88, beds: 25, score: 91, region: 'Western Europe' },
  { iso: 'ISR', name: 'Israel', lat: 31.0, lng: 34.9, physicians: 46.4, uhc: 87, beds: 30, score: 91, region: 'Middle East' },
  { iso: 'CAN', name: 'Canada', lat: 56.1, lng: -106.3, physicians: 24.4, uhc: 88, beds: 25, score: 90, region: 'North America' },
  { iso: 'KOR', name: 'South Korea', lat: 35.9, lng: 127.8, physicians: 24.8, uhc: 87, beds: 124, score: 89, region: 'East Asia' },
  { iso: 'SVN', name: 'Slovenia', lat: 46.2, lng: 14.8, physicians: 31.3, uhc: 86, beds: 45, score: 88, region: 'Eastern Europe' },
  { iso: 'GRC', name: 'Greece', lat: 39.1, lng: 21.8, physicians: 62.3, uhc: 82, beds: 42, score: 84, region: 'Western Europe' },
  { iso: 'SVK', name: 'Slovakia', lat: 48.7, lng: 19.7, physicians: 34.0, uhc: 83, beds: 58, score: 84, region: 'Eastern Europe' },
  { iso: 'USA', name: 'United States', lat: 37.1, lng: -95.7, physicians: 26.2, uhc: 83, beds: 29, score: 85, region: 'North America' },
  { iso: 'SGP', name: 'Singapore', lat: 1.3, lng: 103.8, physicians: 23.4, uhc: 88, beds: 25, score: 90, region: 'Southeast Asia' },
  { iso: 'NZL', name: 'New Zealand', lat: -40.9, lng: 174.9, physicians: 32.0, uhc: 87, beds: 27, score: 90, region: 'Oceania' },
  { iso: 'CZE', name: 'Czech Republic', lat: 49.8, lng: 15.5, physicians: 41.1, uhc: 85, beds: 66, score: 88, region: 'Eastern Europe' },
  { iso: 'URY', name: 'Uruguay', lat: -32.5, lng: -55.8, physicians: 50.5, uhc: 84, beds: 27, score: 83, region: 'Latin America' },
  { iso: 'CHL', name: 'Chile', lat: -35.7, lng: -71.5, physicians: 27.9, uhc: 83, beds: 21, score: 80, region: 'Latin America' },
  { iso: 'POL', name: 'Poland', lat: 51.9, lng: 19.1, physicians: 24.4, uhc: 82, beds: 65, score: 82, region: 'Eastern Europe' },
  { iso: 'ARG', name: 'Argentina', lat: -38.4, lng: -63.6, physicians: 39.9, uhc: 80, beds: 50, score: 78, region: 'Latin America' },
  { iso: 'CHN', name: 'China', lat: 35.9, lng: 104.2, physicians: 19.8, uhc: 82, beds: 65, score: 78, region: 'East Asia' },
  { iso: 'BLR', name: 'Belarus', lat: 53.7, lng: 28.0, physicians: 40.1, uhc: 79, beds: 110, score: 78, region: 'Eastern Europe' },
  { iso: 'BRA', name: 'Brazil', lat: -14.2, lng: -51.9, physicians: 21.6, uhc: 79, beds: 20, score: 72, region: 'Latin America' },
  { iso: 'TUR', name: 'Turkey', lat: 38.9, lng: 35.2, physicians: 18.9, uhc: 76, beds: 29, score: 73, region: 'Middle East' },
  { iso: 'THA', name: 'Thailand', lat: 15.9, lng: 100.9, physicians: 8.6, uhc: 80, beds: 21, score: 73, region: 'Southeast Asia' },
  { iso: 'MYS', name: 'Malaysia', lat: 4.2, lng: 108.0, physicians: 15.4, uhc: 78, beds: 19, score: 73, region: 'Southeast Asia' },
  { iso: 'SAU', name: 'Saudi Arabia', lat: 23.9, lng: 45.1, physicians: 26.1, uhc: 77, beds: 22, score: 74, region: 'Middle East' },
  { iso: 'ARE', name: 'UAE', lat: 24.0, lng: 53.8, physicians: 25.5, uhc: 80, beds: 14, score: 77, region: 'Middle East' },
  { iso: 'KAZ', name: 'Kazakhstan', lat: 48.0, lng: 66.9, physicians: 39.4, uhc: 74, beds: 61, score: 74, region: 'Central Asia' },
  { iso: 'RUS', name: 'Russia', lat: 61.5, lng: 105.3, physicians: 37.4, uhc: 74, beds: 81, score: 74, region: 'Eastern Europe' },
  { iso: 'BGR', name: 'Bulgaria', lat: 42.7, lng: 25.5, physicians: 40.3, uhc: 72, beds: 76, score: 74, region: 'Eastern Europe' },
  { iso: 'IRN', name: 'Iran', lat: 32.4, lng: 53.7, physicians: 15.8, uhc: 75, beds: 17, score: 68, region: 'Middle East' },
  { iso: 'VNM', name: 'Vietnam', lat: 14.1, lng: 108.3, physicians: 9.0, uhc: 73, beds: 32, score: 68, region: 'Southeast Asia' },
  { iso: 'LKA', name: 'Sri Lanka', lat: 7.9, lng: 80.8, physicians: 10.1, uhc: 73, beds: 42, score: 68, region: 'South Asia' },
  { iso: 'JOR', name: 'Jordan', lat: 30.6, lng: 36.2, physicians: 23.5, uhc: 72, beds: 15, score: 67, region: 'Middle East' },
  { iso: 'MEX', name: 'Mexico', lat: 23.6, lng: -102.6, physicians: 23.9, uhc: 73, beds: 15, score: 67, region: 'Latin America' },
  { iso: 'COL', name: 'Colombia', lat: 4.6, lng: -74.3, physicians: 21.9, uhc: 75, beds: 17, score: 68, region: 'Latin America' },
  { iso: 'ZAF', name: 'South Africa', lat: -30.6, lng: 22.9, physicians: 9.1, uhc: 69, beds: 23, score: 62, region: 'Sub-Saharan Africa' },
  { iso: 'PER', name: 'Peru', lat: -9.2, lng: -75.0, physicians: 12.9, uhc: 74, beds: 16, score: 62, region: 'Latin America' },
  { iso: 'TUN', name: 'Tunisia', lat: 33.9, lng: 9.5, physicians: 13.2, uhc: 72, beds: 22, score: 66, region: 'North Africa' },
  { iso: 'DZA', name: 'Algeria', lat: 28.0, lng: 1.7, physicians: 17.7, uhc: 69, beds: 19, score: 62, region: 'North Africa' },
  { iso: 'DOM', name: 'Dominican Republic', lat: 18.7, lng: -70.2, physicians: 14.0, uhc: 71, beds: 17, score: 62, region: 'Latin America' },
  { iso: 'EGY', name: 'Egypt', lat: 26.8, lng: 30.8, physicians: 7.7, uhc: 65, beds: 16, score: 56, region: 'North Africa' },
  { iso: 'IND', name: 'India', lat: 20.6, lng: 78.9, physicians: 7.3, uhc: 65, beds: 5, score: 55, region: 'South Asia' },
  { iso: 'MAR', name: 'Morocco', lat: 31.8, lng: -7.1, physicians: 7.3, uhc: 65, beds: 11, score: 54, region: 'North Africa' },
  { iso: 'PHL', name: 'Philippines', lat: 12.9, lng: 121.8, physicians: 6.0, uhc: 69, beds: 10, score: 58, region: 'Southeast Asia' },
  { iso: 'NIC', name: 'Nicaragua', lat: 12.9, lng: -85.2, physicians: 8.1, uhc: 64, beds: 9, score: 50, region: 'Latin America' },
  { iso: 'IDN', name: 'Indonesia', lat: -0.8, lng: 113.9, physicians: 4.7, uhc: 59, beds: 12, score: 50, region: 'Southeast Asia' },
  { iso: 'VEN', name: 'Venezuela', lat: 6.4, lng: -66.6, physicians: 16.4, uhc: 67, beds: 8, score: 52, region: 'Latin America' },
  { iso: 'BOL', name: 'Bolivia', lat: -16.3, lng: -63.6, physicians: 9.9, uhc: 66, beds: 11, score: 52, region: 'Latin America' },
  { iso: 'PRY', name: 'Paraguay', lat: -23.4, lng: -58.4, physicians: 14.5, uhc: 68, beds: 13, score: 55, region: 'Latin America' },
  { iso: 'RWA', name: 'Rwanda', lat: -1.9, lng: 29.9, physicians: 1.3, uhc: 61, beds: 16, score: 44, region: 'Sub-Saharan Africa' },
  { iso: 'KHM', name: 'Cambodia', lat: 12.6, lng: 104.9, physicians: 1.7, uhc: 59, beds: 8, score: 42, region: 'Southeast Asia' },
  { iso: 'BGD', name: 'Bangladesh', lat: 23.7, lng: 90.4, physicians: 5.8, uhc: 54, beds: 8, score: 43, region: 'South Asia' },
  { iso: 'MMR', name: 'Myanmar', lat: 19.2, lng: 96.7, physicians: 6.6, uhc: 53, beds: 10, score: 42, region: 'Southeast Asia' },
  { iso: 'IRQ', name: 'Iraq', lat: 33.2, lng: 43.7, physicians: 8.1, uhc: 55, beds: 13, score: 45, region: 'Middle East' },
  { iso: 'NPL', name: 'Nepal', lat: 28.4, lng: 84.1, physicians: 7.2, uhc: 57, beds: 3, score: 45, region: 'South Asia' },
  { iso: 'GTM', name: 'Guatemala', lat: 15.8, lng: -90.2, physicians: 3.5, uhc: 64, beds: 6, score: 45, region: 'Latin America' },
  { iso: 'DJI', name: 'Djibouti', lat: 11.8, lng: 42.6, physicians: 2.2, uhc: 50, beds: 14, score: 36, region: 'Sub-Saharan Africa' },
  { iso: 'SEN', name: 'Senegal', lat: 14.5, lng: -14.5, physicians: 0.7, uhc: 50, beds: 4, score: 32, region: 'Sub-Saharan Africa' },
  { iso: 'PAK', name: 'Pakistan', lat: 30.4, lng: 69.3, physicians: 9.8, uhc: 47, beds: 6, score: 38, region: 'South Asia' },
  { iso: 'KEN', name: 'Kenya', lat: 0.0, lng: 38.0, physicians: 2.1, uhc: 56, beds: 14, score: 38, region: 'Sub-Saharan Africa' },
  { iso: 'GHA', name: 'Ghana', lat: 7.9, lng: -1.0, physicians: 1.5, uhc: 54, beds: 9, score: 38, region: 'Sub-Saharan Africa' },
  { iso: 'NGA', name: 'Nigeria', lat: 9.1, lng: 8.7, physicians: 3.8, uhc: 44, beds: 5, score: 30, region: 'Sub-Saharan Africa' },
  { iso: 'UGA', name: 'Uganda', lat: 1.4, lng: 32.3, physicians: 0.5, uhc: 50, beds: 5, score: 30, region: 'Sub-Saharan Africa' },
  { iso: 'CMR', name: 'Cameroon', lat: 3.8, lng: 11.5, physicians: 0.9, uhc: 45, beds: 15, score: 30, region: 'Sub-Saharan Africa' },
  { iso: 'CIV', name: "Côte d'Ivoire", lat: 7.5, lng: -5.5, physicians: 1.7, uhc: 46, beds: 4, score: 30, region: 'Sub-Saharan Africa' },
  { iso: 'ZMB', name: 'Zambia', lat: -13.1, lng: 27.8, physicians: 1.0, uhc: 49, beds: 20, score: 32, region: 'Sub-Saharan Africa' },
  { iso: 'ZWE', name: 'Zimbabwe', lat: -19.0, lng: 29.2, physicians: 2.1, uhc: 50, beds: 17, score: 34, region: 'Sub-Saharan Africa' },
  { iso: 'AGO', name: 'Angola', lat: -11.2, lng: 17.9, physicians: 2.2, uhc: 42, beds: 8, score: 28, region: 'Sub-Saharan Africa' },
  { iso: 'MOZ', name: 'Mozambique', lat: -18.7, lng: 35.5, physicians: 0.7, uhc: 44, beds: 7, score: 26, region: 'Sub-Saharan Africa' },
  { iso: 'BFA', name: 'Burkina Faso', lat: 12.4, lng: -1.6, physicians: 0.7, uhc: 43, beds: 4, score: 26, region: 'Sub-Saharan Africa' },
  { iso: 'SDN', name: 'Sudan', lat: 12.9, lng: 30.2, physicians: 2.7, uhc: 40, beds: 7, score: 26, region: 'Sub-Saharan Africa' },
  { iso: 'MDG', name: 'Madagascar', lat: -18.8, lng: 46.9, physicians: 1.9, uhc: 40, beds: 2, score: 24, region: 'Sub-Saharan Africa' },
  { iso: 'MWI', name: 'Malawi', lat: -13.3, lng: 34.3, physicians: 0.3, uhc: 46, beds: 14, score: 26, region: 'Sub-Saharan Africa' },
  { iso: 'TZA', name: 'Tanzania', lat: -6.4, lng: 34.9, physicians: 0.4, uhc: 47, beds: 7, score: 28, region: 'Sub-Saharan Africa' },
  { iso: 'MLI', name: 'Mali', lat: 17.6, lng: -4.0, physicians: 1.3, uhc: 37, beds: 1, score: 22, region: 'Sub-Saharan Africa' },
  { iso: 'ETH', name: 'Ethiopia', lat: 9.1, lng: 40.5, physicians: 0.8, uhc: 40, beds: 3, score: 22, region: 'Sub-Saharan Africa' },
  { iso: 'COD', name: 'DR Congo', lat: -4.0, lng: 21.8, physicians: 0.6, uhc: 37, beds: 8, score: 22, region: 'Sub-Saharan Africa' },
  { iso: 'BDI', name: 'Burundi', lat: -3.4, lng: 30.0, physicians: 0.5, uhc: 40, beds: 8, score: 22, region: 'Sub-Saharan Africa' },
  { iso: 'NER', name: 'Niger', lat: 17.6, lng: 8.1, physicians: 0.4, uhc: 37, beds: 3, score: 20, region: 'Sub-Saharan Africa' },
  { iso: 'YEM', name: 'Yemen', lat: 15.6, lng: 47.8, physicians: 3.1, uhc: 38, beds: 7, score: 20, region: 'Middle East' },
  { iso: 'TCD', name: 'Chad', lat: 15.5, lng: 18.7, physicians: 0.5, uhc: 32, beds: 4, score: 18, region: 'Sub-Saharan Africa' },
  { iso: 'HTI', name: 'Haiti', lat: 18.9, lng: -72.3, physicians: 0.3, uhc: 39, beds: 1, score: 18, region: 'Latin America' },
  { iso: 'SSD', name: 'South Sudan', lat: 6.9, lng: 31.3, physicians: 0.4, uhc: 28, beds: 2, score: 14, region: 'Sub-Saharan Africa' },
  { iso: 'SOM', name: 'Somalia', lat: 5.2, lng: 46.2, physicians: 0.2, uhc: 24, beds: 1, score: 12, region: 'Sub-Saharan Africa' },
  { iso: 'AFG', name: 'Afghanistan', lat: 33.9, lng: 67.7, physicians: 2.8, uhc: 36, beds: 4, score: 22, region: 'South Asia' },
  { iso: 'SYR', name: 'Syria', lat: 35.0, lng: 38.0, physicians: 12.9, uhc: 49, beds: 15, score: 35, region: 'Middle East' },
];

const SCORE_BANDS = [
  { min: 85, label: 'Strong',   color: '#15803d', bg: '#dcfce7', dot: '#16a34a' },
  { min: 70, label: 'Moderate', color: '#4d7c0f', bg: '#ecfccb', dot: '#65a30d' },
  { min: 55, label: 'Weak',     color: '#92400e', bg: '#fef9c3', dot: '#ca8a04' },
  { min: 40, label: 'Poor',     color: '#9a3412', bg: '#ffedd5', dot: '#ea580c' },
  { min: 25, label: 'Critical', color: '#991b1b', bg: '#fee2e2', dot: '#dc2626' },
  { min: 0,  label: 'Crisis',   color: '#7f1d1d', bg: '#fce7f3', dot: '#9f1239' },
];

function getBand(score) {
  return SCORE_BANDS.find(b => score >= b.min) || SCORE_BANDS[SCORE_BANDS.length - 1];
}

const WHO_MIN  = 10;
const CRISIS   = COUNTRY_DATA.filter(c => c.score < 40).sort((a, b) => a.score - b.score);
const STRONG   = COUNTRY_DATA.filter(c => c.score >= 85).sort((a, b) => b.score - a.score);

const CITIES = [
  // North America
  { name: 'New York', lat: 40.71, lng: -74.01, pop: 8.3, country: 'USA' },
  { name: 'Los Angeles', lat: 34.05, lng: -118.24, pop: 4.0, country: 'USA' },
  { name: 'Chicago', lat: 41.88, lng: -87.63, pop: 2.7, country: 'USA' },
  { name: 'Houston', lat: 29.76, lng: -95.37, pop: 2.3, country: 'USA' },
  { name: 'Toronto', lat: 43.65, lng: -79.38, pop: 2.9, country: 'CAN' },
  { name: 'Mexico City', lat: 19.43, lng: -99.13, pop: 21.6, country: 'MEX' },
  { name: 'Guadalajara', lat: 20.66, lng: -103.35, pop: 5.3, country: 'MEX' },
  { name: 'Monterrey', lat: 25.67, lng: -100.31, pop: 4.6, country: 'MEX' },
  { name: 'Vancouver', lat: 49.25, lng: -123.12, pop: 2.5, country: 'CAN' },
  { name: 'Havana', lat: 23.13, lng: -82.38, pop: 2.1, country: 'CUB' },
  { name: 'Guatemala City', lat: 14.64, lng: -90.51, pop: 2.9, country: 'GTM' },
  { name: 'San Salvador', lat: 13.69, lng: -89.19, pop: 1.1, country: 'SLV' },
  { name: 'Tegucigalpa', lat: 14.07, lng: -87.21, pop: 1.4, country: 'HND' },
  { name: 'Managua', lat: 12.13, lng: -86.29, pop: 1.1, country: 'NIC' },
  { name: 'Panama City', lat: 8.99, lng: -79.52, pop: 1.1, country: 'PAN' },
  { name: 'Port-au-Prince', lat: 18.54, lng: -72.34, pop: 2.6, country: 'HTI' },
  { name: 'Santo Domingo', lat: 18.48, lng: -69.90, pop: 3.3, country: 'DOM' },
  // South America
  { name: 'São Paulo', lat: -23.55, lng: -46.63, pop: 12.3, country: 'BRA' },
  { name: 'Rio de Janeiro', lat: -22.91, lng: -43.17, pop: 6.7, country: 'BRA' },
  { name: 'Brasília', lat: -15.78, lng: -47.93, pop: 3.0, country: 'BRA' },
  { name: 'Salvador', lat: -12.97, lng: -38.50, pop: 2.9, country: 'BRA' },
  { name: 'Buenos Aires', lat: -34.60, lng: -58.38, pop: 15.1, country: 'ARG' },
  { name: 'Córdoba', lat: -31.42, lng: -64.19, pop: 1.6, country: 'ARG' },
  { name: 'Lima', lat: -12.05, lng: -77.04, pop: 11.0, country: 'PER' },
  { name: 'Bogotá', lat: 4.71, lng: -74.07, pop: 11.3, country: 'COL' },
  { name: 'Medellín', lat: 6.25, lng: -75.56, pop: 2.6, country: 'COL' },
  { name: 'Santiago', lat: -33.46, lng: -70.65, pop: 6.8, country: 'CHL' },
  { name: 'Caracas', lat: 10.48, lng: -66.88, pop: 2.9, country: 'VEN' },
  { name: 'Quito', lat: -0.23, lng: -78.52, pop: 2.0, country: 'ECU' },
  { name: 'Guayaquil', lat: -2.19, lng: -79.89, pop: 2.7, country: 'ECU' },
  { name: 'La Paz', lat: -16.50, lng: -68.15, pop: 1.8, country: 'BOL' },
  { name: 'Asunción', lat: -25.29, lng: -57.65, pop: 1.1, country: 'PRY' },
  { name: 'Montevideo', lat: -34.90, lng: -56.19, pop: 1.4, country: 'URY' },
  // Western Europe
  { name: 'London', lat: 51.51, lng: -0.13, pop: 9.0, country: 'GBR' },
  { name: 'Paris', lat: 48.86, lng: 2.35, pop: 10.8, country: 'FRA' },
  { name: 'Berlin', lat: 52.52, lng: 13.40, pop: 3.7, country: 'DEU' },
  { name: 'Munich', lat: 48.14, lng: 11.58, pop: 1.5, country: 'DEU' },
  { name: 'Hamburg', lat: 53.55, lng: 10.00, pop: 1.8, country: 'DEU' },
  { name: 'Madrid', lat: 40.42, lng: -3.70, pop: 6.7, country: 'ESP' },
  { name: 'Barcelona', lat: 41.39, lng: 2.15, pop: 5.6, country: 'ESP' },
  { name: 'Rome', lat: 41.90, lng: 12.49, pop: 4.3, country: 'ITA' },
  { name: 'Milan', lat: 45.46, lng: 9.19, pop: 3.1, country: 'ITA' },
  { name: 'Amsterdam', lat: 52.37, lng: 4.90, pop: 1.1, country: 'NLD' },
  { name: 'Brussels', lat: 50.85, lng: 4.35, pop: 2.1, country: 'BEL' },
  { name: 'Vienna', lat: 48.21, lng: 16.37, pop: 1.9, country: 'AUT' },
  { name: 'Zurich', lat: 47.38, lng: 8.54, pop: 1.4, country: 'CHE' },
  { name: 'Stockholm', lat: 59.33, lng: 18.07, pop: 1.6, country: 'SWE' },
  { name: 'Oslo', lat: 59.91, lng: 10.75, pop: 1.1, country: 'NOR' },
  { name: 'Copenhagen', lat: 55.68, lng: 12.57, pop: 1.3, country: 'DNK' },
  { name: 'Lisbon', lat: 38.72, lng: -9.14, pop: 2.9, country: 'PRT' },
  // Eastern Europe
  { name: 'Moscow', lat: 55.75, lng: 37.62, pop: 12.5, country: 'RUS' },
  { name: 'Saint Petersburg', lat: 59.94, lng: 30.32, pop: 5.4, country: 'RUS' },
  { name: 'Warsaw', lat: 52.23, lng: 21.01, pop: 1.8, country: 'POL' },
  { name: 'Kyiv', lat: 50.45, lng: 30.52, pop: 2.9, country: 'UKR' },
  { name: 'Bucharest', lat: 44.43, lng: 26.10, pop: 1.8, country: 'ROU' },
  { name: 'Budapest', lat: 47.50, lng: 19.04, pop: 1.7, country: 'HUN' },
  { name: 'Prague', lat: 50.08, lng: 14.44, pop: 1.3, country: 'CZE' },
  { name: 'Belgrade', lat: 44.82, lng: 20.46, pop: 1.7, country: 'SRB' },
  { name: 'Sofia', lat: 42.70, lng: 23.32, pop: 1.2, country: 'BGR' },
  { name: 'Minsk', lat: 53.90, lng: 27.57, pop: 2.0, country: 'BLR' },
  // Middle East
  { name: 'Istanbul', lat: 41.01, lng: 28.95, pop: 15.5, country: 'TUR' },
  { name: 'Ankara', lat: 39.92, lng: 32.85, pop: 5.7, country: 'TUR' },
  { name: 'Tehran', lat: 35.69, lng: 51.39, pop: 9.1, country: 'IRN' },
  { name: 'Baghdad', lat: 33.34, lng: 44.40, pop: 7.7, country: 'IRQ' },
  { name: 'Riyadh', lat: 24.69, lng: 46.72, pop: 7.7, country: 'SAU' },
  { name: 'Jeddah', lat: 21.54, lng: 39.17, pop: 4.7, country: 'SAU' },
  { name: 'Dubai', lat: 25.20, lng: 55.27, pop: 3.3, country: 'ARE' },
  { name: 'Amman', lat: 31.96, lng: 35.95, pop: 4.3, country: 'JOR' },
  { name: 'Damascus', lat: 33.51, lng: 36.29, pop: 2.5, country: 'SYR' },
  { name: 'Sana\'a', lat: 15.37, lng: 44.19, pop: 2.8, country: 'YEM' },
  { name: 'Kabul', lat: 34.53, lng: 69.17, pop: 4.6, country: 'AFG' },
  { name: 'Tel Aviv', lat: 32.09, lng: 34.79, pop: 4.3, country: 'ISR' },
  // South Asia
  { name: 'Delhi', lat: 28.70, lng: 77.10, pop: 32.9, country: 'IND' },
  { name: 'Mumbai', lat: 19.08, lng: 72.88, pop: 20.7, country: 'IND' },
  { name: 'Kolkata', lat: 22.57, lng: 88.36, pop: 14.9, country: 'IND' },
  { name: 'Bangalore', lat: 12.97, lng: 77.59, pop: 12.8, country: 'IND' },
  { name: 'Chennai', lat: 13.08, lng: 80.27, pop: 10.9, country: 'IND' },
  { name: 'Hyderabad', lat: 17.38, lng: 78.49, pop: 10.5, country: 'IND' },
  { name: 'Ahmedabad', lat: 23.03, lng: 72.58, pop: 8.4, country: 'IND' },
  { name: 'Pune', lat: 18.52, lng: 73.86, pop: 7.4, country: 'IND' },
  { name: 'Dhaka', lat: 23.81, lng: 90.41, pop: 21.0, country: 'BGD' },
  { name: 'Chittagong', lat: 22.36, lng: 91.78, pop: 5.0, country: 'BGD' },
  { name: 'Karachi', lat: 24.86, lng: 67.01, pop: 16.1, country: 'PAK' },
  { name: 'Lahore', lat: 31.55, lng: 74.34, pop: 13.1, country: 'PAK' },
  { name: 'Colombo', lat: 6.93, lng: 79.85, pop: 0.8, country: 'LKA' },
  { name: 'Kathmandu', lat: 27.72, lng: 85.32, pop: 1.5, country: 'NPL' },
  // East & Southeast Asia
  { name: 'Tokyo', lat: 35.68, lng: 139.69, pop: 13.9, country: 'JPN' },
  { name: 'Osaka', lat: 34.69, lng: 135.50, pop: 2.7, country: 'JPN' },
  { name: 'Beijing', lat: 39.91, lng: 116.39, pop: 21.5, country: 'CHN' },
  { name: 'Shanghai', lat: 31.23, lng: 121.47, pop: 24.2, country: 'CHN' },
  { name: 'Chongqing', lat: 29.56, lng: 106.55, pop: 8.8, country: 'CHN' },
  { name: 'Guangzhou', lat: 23.13, lng: 113.26, pop: 13.5, country: 'CHN' },
  { name: 'Shenzhen', lat: 22.54, lng: 114.06, pop: 12.5, country: 'CHN' },
  { name: 'Wuhan', lat: 30.59, lng: 114.31, pop: 8.3, country: 'CHN' },
  { name: 'Chengdu', lat: 30.66, lng: 104.07, pop: 8.8, country: 'CHN' },
  { name: 'Seoul', lat: 37.57, lng: 126.98, pop: 9.8, country: 'KOR' },
  { name: 'Busan', lat: 35.10, lng: 129.04, pop: 3.4, country: 'KOR' },
  { name: 'Singapore', lat: 1.35, lng: 103.82, pop: 5.9, country: 'SGP' },
  { name: 'Jakarta', lat: -6.21, lng: 106.85, pop: 34.5, country: 'IDN' },
  { name: 'Surabaya', lat: -7.25, lng: 112.75, pop: 2.9, country: 'IDN' },
  { name: 'Bandung', lat: -6.92, lng: 107.61, pop: 2.4, country: 'IDN' },
  { name: 'Manila', lat: 14.60, lng: 120.98, pop: 13.9, country: 'PHL' },
  { name: 'Ho Chi Minh City', lat: 10.82, lng: 106.63, pop: 8.9, country: 'VNM' },
  { name: 'Hanoi', lat: 21.03, lng: 105.85, pop: 5.1, country: 'VNM' },
  { name: 'Bangkok', lat: 13.75, lng: 100.52, pop: 10.5, country: 'THA' },
  { name: 'Yangon', lat: 16.87, lng: 96.14, pop: 5.2, country: 'MMR' },
  { name: 'Kuala Lumpur', lat: 3.14, lng: 101.69, pop: 1.8, country: 'MYS' },
  { name: 'Phnom Penh', lat: 11.57, lng: 104.92, pop: 2.1, country: 'KHM' },
  { name: 'Taipei', lat: 25.05, lng: 121.53, pop: 2.7, country: 'TWN' },
  // Central Asia
  { name: 'Almaty', lat: 43.24, lng: 76.89, pop: 1.8, country: 'KAZ' },
  { name: 'Tashkent', lat: 41.30, lng: 69.24, pop: 2.5, country: 'UZB' },
  // Africa
  { name: 'Cairo', lat: 30.04, lng: 31.24, pop: 20.9, country: 'EGY' },
  { name: 'Alexandria', lat: 31.20, lng: 29.92, pop: 5.4, country: 'EGY' },
  { name: 'Casablanca', lat: 33.59, lng: -7.62, pop: 3.7, country: 'MAR' },
  { name: 'Algiers', lat: 36.74, lng: 3.06, pop: 3.9, country: 'DZA' },
  { name: 'Tunis', lat: 36.82, lng: 10.17, pop: 2.4, country: 'TUN' },
  { name: 'Khartoum', lat: 15.55, lng: 32.53, pop: 5.2, country: 'SDN' },
  { name: 'Addis Ababa', lat: 9.03, lng: 38.74, pop: 5.0, country: 'ETH' },
  { name: 'Nairobi', lat: -1.29, lng: 36.82, pop: 4.4, country: 'KEN' },
  { name: 'Dar es Salaam', lat: -6.79, lng: 39.21, pop: 6.7, country: 'TZA' },
  { name: 'Lagos', lat: 6.52, lng: 3.38, pop: 15.4, country: 'NGA' },
  { name: 'Kano', lat: 12.00, lng: 8.52, pop: 3.8, country: 'NGA' },
  { name: 'Ibadan', lat: 7.38, lng: 3.90, pop: 3.5, country: 'NGA' },
  { name: 'Kinshasa', lat: -4.32, lng: 15.32, pop: 15.6, country: 'COD' },
  { name: 'Luanda', lat: -8.84, lng: 13.23, pop: 8.3, country: 'AGO' },
  { name: 'Dakar', lat: 14.72, lng: -17.47, pop: 3.7, country: 'SEN' },
  { name: 'Accra', lat: 5.56, lng: -0.20, pop: 2.6, country: 'GHA' },
  { name: 'Abidjan', lat: 5.35, lng: -4.01, pop: 5.5, country: 'CIV' },
  { name: 'Douala', lat: 4.05, lng: 9.70, pop: 3.3, country: 'CMR' },
  { name: 'Johannesburg', lat: -26.20, lng: 28.04, pop: 5.6, country: 'ZAF' },
  { name: 'Cape Town', lat: -33.93, lng: 18.42, pop: 4.6, country: 'ZAF' },
  { name: 'Kampala', lat: 0.32, lng: 32.58, pop: 3.7, country: 'UGA' },
  { name: 'Maputo', lat: -25.97, lng: 32.59, pop: 1.1, country: 'MOZ' },
  { name: 'Lusaka', lat: -15.42, lng: 28.28, pop: 2.5, country: 'ZMB' },
  { name: 'Harare', lat: -17.83, lng: 31.05, pop: 1.5, country: 'ZWE' },
  { name: 'Antananarivo', lat: -18.92, lng: 47.54, pop: 1.4, country: 'MDG' },
  { name: 'Bamako', lat: 12.65, lng: -8.00, pop: 2.7, country: 'MLI' },
  { name: 'Ouagadougou', lat: 12.36, lng: -1.53, pop: 3.1, country: 'BFA' },
  { name: 'Niamey', lat: 13.51, lng: 2.12, pop: 1.3, country: 'NER' },
  { name: "N'Djamena", lat: 12.11, lng: 15.05, pop: 1.4, country: 'TCD' },
  { name: 'Mogadishu', lat: 2.04, lng: 45.34, pop: 2.4, country: 'SOM' },
  { name: 'Juba', lat: 4.86, lng: 31.57, pop: 0.4, country: 'SSD' },
  { name: 'Kigali', lat: -1.94, lng: 30.06, pop: 1.2, country: 'RWA' },
  { name: 'Djibouti', lat: 11.59, lng: 43.15, pop: 0.6, country: 'DJI' },
  { name: 'Blantyre', lat: -15.79, lng: 35.00, pop: 0.8, country: 'MWI' },
  { name: 'Bujumbura', lat: -3.39, lng: 29.36, pop: 1.0, country: 'BDI' },
  // Oceania
  { name: 'Sydney', lat: -33.87, lng: 151.21, pop: 5.3, country: 'AUS' },
  { name: 'Melbourne', lat: -37.81, lng: 144.96, pop: 5.1, country: 'AUS' },
  { name: 'Auckland', lat: -36.87, lng: 174.77, pop: 1.7, country: 'NZL' },
];

// Radius in metres for a given score at a given zoom level.
// At zoom 2  → large blobs; at zoom 6+ → tight circles.
function computeRadius(score, zoom) {
  // base shrinks exponentially as you zoom in
  const base = 500000 / Math.pow(2, Math.max(0, zoom - 2));
  // worse score → slightly larger circle so crisis zones stand out
  const scoreFactor = 0.6 + (100 - score) / 100 * 0.6;
  return Math.max(15000, base * scoreFactor);
}

export default function DeadZoneMap() {
  const mapRef      = useRef(null);
  const leafletMap  = useRef(null);
  const L           = useRef(null);
  const layers      = useRef({});
  const circlesRef  = useRef([]); // [{circle, score}]
  const setSelectedRef = useRef(null); // Store setSelected to avoid closure issues

  const [ready,    setReady]    = useState(false);
  const [selected, setSelected] = useState(null);
  const [active,   setActive]   = useState({ access: true, crisis: true, gap: false });
  const [tab,      setTab]      = useState('crisis');
  const [search,   setSearch]   = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [countryData, setCountryData] = useState(COUNTRY_DATA);

  // ── Fetch real country data from Supabase ──
  useEffect(() => {
    (async () => {
      try {
        const { data, error } = await supabase.from('health_systems').select('*').limit(1000);
        if (error) throw error;
        if (data && data.length > 0) {
          setCountryData(data);
        }
      } catch (e) {
        console.warn('Health systems data not available, using defaults:', e.message);
      }
    })();
  }, []);

  // ── Update ref so click handlers can access latest setSelected ──
  useEffect(() => {
    setSelectedRef.current = setSelected;
  }, []);

  // ── Init Leaflet once ──────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;

    (async () => {
      const Lf = await import('leaflet');
      await import('leaflet/dist/leaflet.css');
      L.current = Lf;

      // Forcibly wipe ALL leaflet container state so StrictMode double-invoke never throws
      const container = mapRef.current;
      if (!container) return;

      // Destroy any previously attached map on this DOM node
      if (container._leaflet_id) {
        try {
          // find and remove the existing map instance stored by leaflet internally
          const existingMap = Lf.map(container);
          existingMap.remove();
        } catch (_) {}
      }
      // Belt-and-suspenders: delete every _leaflet* key Leaflet stamps onto the DOM node
      Object.keys(container).forEach(k => {
        if (k.startsWith('_leaflet')) delete container[k];
      });
      // Also remove any tracked instance in our ref
      if (leafletMap.current) {
        try { leafletMap.current.remove(); } catch (_) {}
        leafletMap.current = null;
      }

      if (cancelled) return;

      const map = Lf.map(container, {
        center: [20, 15], zoom: 2, minZoom: 2, maxZoom: 10,
        zoomControl: false, worldCopyJump: true,
      });

      Lf.tileLayer('https://{s}.basemaps.cartocdn.com/light_nolabels/{z}/{x}/{y}{r}.png', {
        attribution: '© OpenStreetMap © CARTO', subdomains: 'abcd', maxZoom: 19,
      }).addTo(map);

      Lf.tileLayer('https://{s}.basemaps.cartocdn.com/light_only_labels/{z}/{x}/{y}{r}.png', {
        attribution: '', subdomains: 'abcd', maxZoom: 19, pane: 'shadowPane',
      }).addTo(map);

      Lf.control.zoom({ position: 'bottomright' }).addTo(map);

      // ── Access layer ────────────────────────────────────────────────────────
      const accessLayer = Lf.layerGroup();
      const circleEntries = [];

      countryData.forEach(c => {
        const band = getBand(c.score);
        const circle = Lf.circle([c.lat, c.lng], {
          radius:      computeRadius(c.score, 2),
          color:       band.dot,
          fillColor:   band.dot,
          fillOpacity: c.score < 40 ? 0.28 : c.score < 60 ? 0.18 : 0.12,
          weight:      c.score < 40 ? 1.2 : 0.6,
          opacity:     0.55,
        });

        circle.on('click', () => {
          if (setSelectedRef.current) {
            setSelectedRef.current(c);
          }
          map.flyTo([c.lat, c.lng], 5, { duration: 1.1 });
        });

        circle.bindTooltip(
          `<div style="font-family:'Outfit',sans-serif;font-size:12px;padding:2px 4px">
            <b>${c.name}</b><br/>
            <span style="color:${band.dot};font-weight:700">${band.label}</span> · ${c.score}/100
          </div>`,
          { direction: 'top', className: 'mb-tooltip' }
        );

        accessLayer.addLayer(circle);
        circleEntries.push({ circle, score: c.score });
      });

      layers.current.access = accessLayer;
      circlesRef.current     = circleEntries;
      accessLayer.addTo(map);

      // ── Resize circles on every zoom ────────────────────────────────────────
      map.on('zoomend', () => {
        const z = map.getZoom();
        circlesRef.current.forEach(({ circle, score }) => {
          circle.setRadius(computeRadius(score, z));
        });
      });

      // ── Crisis markers ──────────────────────────────────────────────────────
      const crisis = countryData.filter(c => c.score < 40).sort((a, b) => a.score - b.score);
      const crisisLayer = Lf.layerGroup();
      crisis.forEach(c => {
        const icon = Lf.divIcon({
          className: '',
          html: `<div style="width:34px;height:34px;display:flex;align-items:center;justify-content:center">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <circle cx="12" cy="12" r="10" fill="#dc2626" opacity="0.14" style="animation:mbpulse 2s ease-in-out infinite; transform-origin: center;" />
              <circle cx="12" cy="12" r="6.2" fill="#dc2626" stroke="#fff" stroke-width="1.6" style="filter:drop-shadow(0 2px 6px rgba(220,38,38,.45))" />
            </svg>
          </div>`,
          iconSize: [34, 34], iconAnchor: [17, 17],
        });
        const m = Lf.marker([c.lat, c.lng], { icon });
        m.on('click', () => {
          if (setSelectedRef.current) {
            setSelectedRef.current(c);
          }
          map.flyTo([c.lat, c.lng], 5, { duration: 1.1 });
        });
        m.on('mouseover', () => m.openPopup?.());
        crisisLayer.addLayer(m);
      });
      layers.current.crisis = crisisLayer;
      crisisLayer.addTo(map);

      // ── Physician-gap layer ─────────────────────────────────────────────────
      const gapLayer = Lf.layerGroup();
      countryData.filter(c => c.physicians < WHO_MIN).forEach(c => {
        const gap    = WHO_MIN - c.physicians;
        const circle = Lf.circle([c.lat, c.lng], {
          radius:      Math.max(40000, gap * 28000),
          color:       '#ea580c', fillColor: '#fdba74',
          fillOpacity: 0.1, weight: 1.2, opacity: 0.5,
          dashArray:   '6 5',
        });
        circle.bindTooltip(
          `<div style="font-family:'Outfit',sans-serif;font-size:12px;padding:2px 4px">
            <b>${c.name}</b><br/>
            ${c.physicians.toFixed(1)} doctors/10k — needs ${(WHO_MIN - c.physicians).toFixed(1)} more
          </div>`,
          { direction: 'top', className: 'mb-tooltip' }
        );
        gapLayer.addLayer(circle);
      });
      layers.current.gap = gapLayer;

      // ── City layer ──────────────────────────────────────────────────────────
      const cityLayer = Lf.layerGroup();
      CITIES.forEach(city => {  // Keep CITIES for now (hardcoded locations)
        const size = city.pop >= 10 ? 5 : city.pop >= 5 ? 4 : city.pop >= 2 ? 3 : 2.5;
        const icon = Lf.divIcon({
          className: '',
          html: `<div style="width:${size * 2}px;height:${size * 2}px;border-radius:50%;background:#e2e8f0;border:1.5px solid rgba(255,255,255,0.5);box-shadow:0 0 ${size * 2}px rgba(200,220,255,0.4);opacity:0.75"></div>`,
          iconSize: [size * 2, size * 2],
          iconAnchor: [size, size],
        });
        const m = Lf.marker([city.lat, city.lng], { icon });
        m.bindTooltip(
          `<div style="font-family:'Outfit',sans-serif;font-size:12px;padding:2px 4px">
            <b>${city.name}</b><br/>
            <span style="color:#94a3b8">Pop. ${city.pop}M · ${city.country}</span>
          </div>`,
          { direction: 'top', className: 'mb-tooltip' }
        );
        cityLayer.addLayer(m);
      });
      layers.current.city = cityLayer;
      cityLayer.addTo(map);

      // Hide city dots at low zoom, show from zoom 4+
      map.on('zoomend', () => {
        const z = map.getZoom();
        if (z >= 4) cityLayer.addTo(map);
        else cityLayer.remove();
      });
      // Initial state
      cityLayer.remove(); // always hidden initially; shown only after zoom 4+

      if (cancelled) { map.remove(); return; }
      leafletMap.current = map;
      setReady(true);
    })();

    return () => {
      cancelled = true;
      if (leafletMap.current) {
        leafletMap.current.remove();
        leafletMap.current = null;
        circlesRef.current = [];
        layers.current = {};
      }
    };
  }, []);

  // ── Sync layer visibility ──────────────────────────────────────────────────
  useEffect(() => {
    if (!leafletMap.current || !ready) return;
    const map = leafletMap.current;
    Object.entries(layers.current).forEach(([key, layer]) => {
      active[key] ? layer.addTo(map) : layer.remove();
    });
  }, [active, ready]);

  const searchResults = search.trim().length > 1
    ? countryData.filter(c =>
        c.name.toLowerCase().includes(search.toLowerCase()) ||
        c.region.toLowerCase().includes(search.toLowerCase())
      ).slice(0, 10)
    : [];

  const globalAvg = Math.round(countryData.reduce((s, c) => s + c.score, 0) / countryData.length);
  const belowWHO  = countryData.filter(c => c.physicians < WHO_MIN).length;
  const strong    = countryData.filter(c => c.score >= 85).length;
  const crisis    = countryData.filter(c => c.score < 40).length;

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="map-page" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>

      <style>{`
        html,body { overflow:hidden !important; height:100% !important; margin:0; }
        @keyframes mbpulse { 0%,100%{transform:scale(1);opacity:.2} 50%{transform:scale(1.8);opacity:0} }
        @keyframes drawerIn  { from{transform:translateX(-100%)} to{transform:translateX(0)} }
        @keyframes drawerOut { from{transform:translateX(0)} to{transform:translateX(-100%)} }
        @keyframes fadeUp    { from{opacity:0;transform:translateY(8px)} to{opacity:1;transform:none} }

        .mb-tooltip { background:#0c1220!important; border:none!important; color:#fff!important;
          font-size:12px!important; border-radius:8px!important; padding:6px 10px!important;
          box-shadow:0 4px 14px rgba(0,0,0,.35)!important; }
        .mb-tooltip::before { display:none!important; }

        /* drawer */
        .info-drawer {
          position:absolute; top:0; left:0; bottom:0; width:340px;
          background:var(--surface,#fff); border-right:1px solid var(--border,#e5e7eb);
          z-index:1000; display:flex; flex-direction:column;
          box-shadow:4px 0 24px rgba(0,0,0,.12);
          animation:drawerIn .22s cubic-bezier(.4,0,.2,1) both;
        }
        .info-drawer.closing {
          animation:drawerOut .2s cubic-bezier(.4,0,.2,1) both;
        }

        /* toggle button */
        .drawer-toggle {
          position:absolute; top:50%; left:0; transform:translateY(-50%);
          z-index:1001; width:32px; height:64px;
          background:var(--surface,#fff); border:1px solid var(--border,#e5e7eb);
          border-left:none; border-radius:0 10px 10px 0;
          cursor:pointer; display:flex; align-items:center; justify-content:center;
          box-shadow:3px 0 10px rgba(0,0,0,.1); transition:background .15s;
          font-size:15px; color:var(--ink-2,#374151);
        }
        .drawer-toggle:hover { background:var(--surface-2,#f9fafb); }

        /* tabs inside drawer */
        .mb-tab { padding:8px 14px; border-radius:var(--radius-full,20px); font-size:12.5px; font-weight:600;
          cursor:pointer; border:none; font-family:var(--font-body,sans-serif); color:var(--ink-3,#6b7280);
          background:none; transition:all .15s; }
        .mb-tab.on { background:var(--teal-soft,#e0f2f1); color:var(--teal-dark,#047857); }

        .mb-item { padding:14px 16px; background:var(--surface-2,#f9fafb); border-radius:var(--radius,8px);
          border:1.5px solid var(--border,#e5e7eb); margin-bottom:8px; cursor:pointer; transition:all .15s; }
        .mb-item:hover { border-color:var(--border-2,#d1d5db); box-shadow:0 1px 4px rgba(0,0,0,.06); transform:translateX(2px); }
        .mb-item.sel  { border-color:var(--teal,#0d9488); background:var(--teal-soft,#e0f2f1); }

        .mb-bar      { height:4px; border-radius:2px; margin-top:8px; background:var(--surface-3,#f3f4f6); overflow:hidden; }
        .mb-bar-fill { height:100%; border-radius:2px; transition:width .5s; }
        .mb-stat     { background:var(--surface-2,#f9fafb); border-radius:6px; padding:12px 14px; }
        .mb-stat-label { font-size:11px; color:var(--ink-3,#6b7280); font-weight:600; letter-spacing:.3px; margin-bottom:4px; text-transform:uppercase; }
        .mb-stat-val   { font-size:20px; font-weight:700; line-height:1; }
        .mb-stat-sub   { font-size:11.5px; color:var(--ink-4,#9ca3af); margin-top:3px; }
        .mb-gap-bar    { height:7px; background:var(--surface-3,#f3f4f6); border-radius:4px; overflow:hidden; margin-top:8px; }
        .mb-gap-fill   { height:100%; border-radius:4px; transition:width .6s; }

        /* layer list inside drawer (compact) */
        .layer-row { display:flex; align-items:center; justify-content:space-between;
          padding:10px 14px; border-radius:8px; cursor:pointer; transition:background .15s;
          border:1.5px solid transparent; margin-bottom:6px; }
        .layer-row.on { background:var(--teal-soft,#e0f2f1); border-color:var(--teal,#0d9488); }
        .layer-row:not(.on):hover { background:var(--surface-2,#f9fafb); }
        .layer-left { display:flex; align-items:center; gap:10px; }
        .layer-swatch { width:10px; height:10px; border-radius:50%; flex-shrink:0; }
        .layer-name { font-size:13px; font-weight:600; color:var(--ink,#111827); }
        .toggle { width:36px; height:20px; border-radius:10px; background:var(--surface-3,#e5e7eb);
          position:relative; transition:background .2s; flex-shrink:0; }
        .toggle.on { background:var(--teal,#0d9488); }
        .toggle-knob { position:absolute; top:2px; left:2px; width:16px; height:16px;
          border-radius:50%; background:#fff; box-shadow:0 1px 3px rgba(0,0,0,.2);
          transition:transform .2s; }
        .toggle.on .toggle-knob { transform:translateX(16px); }

        /* summary bar */
        .summary-bar { position:absolute; top:16px; left:50%; transform:translateX(-50%); z-index:800; max-width:calc(100% - 420px);
          background:rgba(12,18,32,.78); backdrop-filter:blur(14px); border-radius:999px;
          padding:9px 20px; display:flex; gap:18px; white-space:nowrap; pointer-events:none; }
        .summary-pill { font-size:12px; font-weight:600; color:rgba(255,255,255,.9); display:flex; align-items:center; gap:6px; }
        .summary-pill span { opacity:.4; }

        /* detail panel */
        .detail-panel { position:fixed; top:64px; right:0; bottom:0; width:300px;
          background:var(--surface,#fff); border-left:1px solid var(--border,#e5e7eb);
          z-index:1100; overflow-y:auto; box-shadow:-4px 0 20px rgba(0,0,0,.1);
          animation:fadeUp .22s cubic-bezier(.4,0,.2,1) both; }

        /* scroll area */
        .drawer-scroll { flex:1; overflow-y:auto; padding:16px 18px; }
        .drawer-scroll::-webkit-scrollbar { width:4px; }
        .drawer-scroll::-webkit-scrollbar-thumb { background:var(--border,#e5e7eb); border-radius:2px; }
      `}</style>

      {/* ══ MAP ════════════════════════════════════════════════════════════════ */}
      <div style={{ flex: 1, minHeight: 0, position: 'relative', marginBottom: '49px' }}>
        <div ref={mapRef} style={{ width: '100%', height: '100%', overflow: 'hidden' }} />

        {!ready && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--surface-2,#f9fafb)' }}>
            <div style={{ textAlign: 'center' }}>
              <div className="spinner" style={{ margin: '0 auto 14px' }} />
              <div style={{ fontSize: 15, color: 'var(--ink-2,#374151)' }}>Loading global health data…</div>
            </div>
          </div>
        )}

        {/* Summary bar */}
        <div className="summary-bar">
          <div className="summary-pill"><Globe size={14} style={{ marginRight: 8 }} />{countryData.length} countries</div>
          <div className="summary-pill"><span>|</span></div>
          <div className="summary-pill" style={{ color: '#fca5a5' }}><AlertTriangle size={14} style={{ marginRight: 8 }} />{crisis} in crisis</div>
          <div className="summary-pill"><span>|</span></div>
          <div className="summary-pill" style={{ color: '#86efac' }}><CheckCircle size={14} style={{ marginRight: 8 }} />{strong} strong</div>
          <div className="summary-pill"><span>|</span></div>
          <div className="summary-pill" style={{ color: '#fed7aa' }}><AlertCircle size={14} style={{ marginRight: 8 }} />{belowWHO} below WHO min</div>
        </div>

        {/* ── Drawer toggle button ────────────────────────────────────────── */}
        {!drawerOpen && (
          <button className="drawer-toggle" onClick={() => setDrawerOpen(true)} title="Open info panel">
            <Menu size={18} />
          </button>
        )}

        {/* ── Collapsible info drawer ─────────────────────────────────────── */}
        {drawerOpen && (
          <div className="info-drawer">

            {/* Drawer header */}
            <div style={{ padding: '18px 18px 0', borderBottom: '1px solid var(--border,#e5e7eb)', paddingBottom: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--ink,#111827)' }}>Global Health Access</div>
                  <div style={{ fontSize: 12, color: 'var(--ink-3,#6b7280)', marginTop: 2 }}>WHO physician density · UHC coverage index</div>
                </div>
                <button onClick={() => setDrawerOpen(false)}
                  style={{ fontSize: 18, color: 'var(--ink-3,#6b7280)', background: 'none', border: 'none', cursor: 'pointer', lineHeight: 1, padding: '0 2px', flexShrink: 0 }}>
                  <ChevronLeft size={18} />
                </button>
              </div>

              {/* Layer toggles */}
              <div style={{ marginBottom: 4 }}>
                <div style={{ fontSize: 11, color: 'var(--ink-3,#6b7280)', fontWeight: 600, letterSpacing: '.5px', textTransform: 'uppercase', marginBottom: 8 }}>
                  Map Layers
                </div>
                {[
                  { id: 'access', label: 'Health Access Index', color: '#16a34a', desc: 'Composite score circles' },
                  { id: 'crisis', label: 'Crisis zones',        color: '#dc2626', desc: 'Score < 40, pulsing' },
                  { id: 'gap',    label: 'Physician deficit',   color: '#ea580c', desc: 'Below WHO 10/10k' },
                ].map(l => (
                  <div key={l.id}
                    className={`layer-row${active[l.id] ? ' on' : ''}`}
                    onClick={() => setActive(p => ({ ...p, [l.id]: !p[l.id] }))}>
                    <div className="layer-left">
                      <div className="layer-swatch" style={{ background: l.color }} />
                      <div>
                        <div className="layer-name">{l.label}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--ink-3,#6b7280)', marginTop: 1 }}>{l.desc}</div>
                      </div>
                    </div>
                    <div className={`toggle${active[l.id] ? ' on' : ''}`}><div className="toggle-knob" /></div>
                  </div>
                ))}
              </div>
            </div>

            {/* Tabs */}
            <div style={{ display: 'flex', gap: 4, padding: '10px 18px', borderBottom: '1px solid var(--border,#e5e7eb)' }}>
              {[
                ['crisis', <AlertTriangle size={14} key="c" />, 'Crisis'],
                ['search', <Search size={14} key="s" />, 'Search'],
                ['legend', <BarChart2 size={14} key="l" />, 'Scale'],
              ].map(([id, Icon, label]) => (
                <button key={id} className={`mb-tab${tab === id ? ' on' : ''}`} onClick={() => setTab(id)}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    {Icon} {label}
                  </span>
                </button>
              ))}
            </div>

            {/* Scrollable tab content */}
            <div className="drawer-scroll">

              {/* ── Crisis ── */}
              {tab === 'crisis' && <>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 18 }}>
                  <div className="mb-stat">
                    <div className="mb-stat-label">Countries in crisis</div>
                    <div className="mb-stat-val" style={{ color: '#dc2626' }}>{CRISIS.length}</div>
                    <div className="mb-stat-sub">Score below 40</div>
                  </div>
                  <div className="mb-stat">
                    <div className="mb-stat-label">Global avg score</div>
                    <div className="mb-stat-val" style={{ color: getBand(globalAvg).dot }}>{globalAvg}</div>
                    <div className="mb-stat-sub">of 100 possible</div>
                  </div>
                  <div className="mb-stat">
                    <div className="mb-stat-label">Below WHO min</div>
                    <div className="mb-stat-val" style={{ color: '#ea580c' }}>{belowWHO}</div>
                    <div className="mb-stat-sub">&lt;10 doctors/10k</div>
                  </div>
                  <div className="mb-stat">
                    <div className="mb-stat-label">Strong systems</div>
                    <div className="mb-stat-val" style={{ color: '#16a34a' }}>{STRONG.length}</div>
                    <div className="mb-stat-sub">Score above 85</div>
                  </div>
                </div>

                <div style={{ fontSize: 11, color: 'var(--ink-3,#6b7280)', fontWeight: 600, letterSpacing: '.5px', textTransform: 'uppercase', marginBottom: 10 }}>
                  Worst performing countries
                </div>

                {countryData.filter(c => c.score < 40).sort((a, b) => a.score - b.score).map((c, i) => {
                  const band = getBand(c.score);
                  return (
                    <div key={i} className={`mb-item${selected?.iso === c.iso ? ' sel' : ''}`}
                      onClick={() => { setSelected(c); leafletMap.current?.flyTo([c.lat, c.lng], 5, { duration: 1.1 }); }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--ink,#111827)' }}>{c.name}</div>
                        <div style={{ fontSize: 11.5, fontWeight: 700, color: band.color, background: band.bg, padding: '2px 8px', borderRadius: 20 }}>
                          {c.score}/100
                        </div>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--ink-3,#6b7280)', marginTop: 4 }}>
                        {c.physicians.toFixed(1)} dr/10k · UHC {c.uhc} · {c.region}
                      </div>
                      <div className="mb-bar">
                        <div className="mb-bar-fill" style={{ width: `${c.score}%`, background: band.dot }} />
                      </div>
                    </div>
                  );
                })}
              </>}

              {/* ── Search ── */}
              {tab === 'search' && <>
                <input
                  style={{ marginBottom: 14, fontSize: 14, width: '100%', padding: '9px 12px',
                    border: '1.5px solid var(--border,#e5e7eb)', borderRadius: 8, outline: 'none',
                    background: 'var(--surface,#fff)', color: 'var(--ink,#111827)', fontFamily: 'inherit' }}
                  placeholder="Country name or region…"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  autoFocus
                />
                {search.length > 1 && searchResults.length === 0 && (
                  <div style={{ color: 'var(--ink-3,#6b7280)', fontSize: 13.5, textAlign: 'center', marginTop: 24 }}>No results</div>
                )}
                {search.length <= 1 && (
                  <div style={{ color: 'var(--ink-4,#9ca3af)', fontSize: 13, textAlign: 'center', marginTop: 24 }}>
                    Search {countryData.length} countries
                  </div>
                )}
                {searchResults.map((c, i) => {
                  const band = getBand(c.score);
                  return (
                    <div key={i} className={`mb-item${selected?.iso === c.iso ? ' sel' : ''}`}
                      onClick={() => { setSelected(c); leafletMap.current?.flyTo([c.lat, c.lng], 5, { duration: 1.1 }); }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div style={{ fontWeight: 700, fontSize: 13.5 }}>{c.name}</div>
                        <div style={{ fontSize: 11.5, fontWeight: 700, color: band.color, background: band.bg, padding: '2px 8px', borderRadius: 20 }}>
                          {band.label}
                        </div>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--ink-3,#6b7280)', marginTop: 4 }}>
                        {c.physicians.toFixed(1)} dr/10k · Score {c.score}/100 · {c.region}
                      </div>
                      <div className="mb-bar">
                        <div className="mb-bar-fill" style={{ width: `${c.score}%`, background: band.dot }} />
                      </div>
                    </div>
                  );
                })}
              </>}

              {/* ── Legend ── */}
              {tab === 'legend' && <>
                <div style={{ fontSize: 11, color: 'var(--ink-3,#6b7280)', fontWeight: 600, letterSpacing: '.5px', textTransform: 'uppercase', marginBottom: 14 }}>
                  Health Access Score scale
                </div>
                {SCORE_BANDS.map((b, i) => {
                  const count = countryData.filter(c => c.score >= b.min && (i === 0 || c.score < SCORE_BANDS[i - 1].min)).length;
                  return (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 0', borderBottom: '1px solid var(--border,#e5e7eb)' }}>
                      <div style={{ width: 14, height: 14, borderRadius: '50%', background: b.dot, flexShrink: 0 }} />
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 700, color: b.color }}>
                          {b.label}
                          <span style={{ fontWeight: 400, color: 'var(--ink-3,#6b7280)', fontSize: 12, marginLeft: 6 }}>
                            {i === 0 ? '85–100' : `${b.min}–${SCORE_BANDS[i - 1].min - 1}`}
                          </span>
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--ink-3,#6b7280)', marginTop: 2 }}>{count} countries</div>
                      </div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink-2,#374151)', fontFamily: 'monospace' }}>{count}</div>
                    </div>
                  );
                })}
                <div style={{ marginTop: 20, padding: '14px 16px', background: 'var(--surface-2,#f9fafb)', borderRadius: 8, fontSize: 12.5, color: 'var(--ink-3,#6b7280)', lineHeight: 1.7 }}>
                  <b style={{ color: 'var(--ink-2,#374151)' }}>Score methodology</b><br />
                  Composite of WHO UHC Service Coverage Index (60%) + physician density per 10,000 (40%). Source: WHO GHO 2020–2023.
                </div>
              </>}

            </div>
          </div>
        )}

        {/* ── Country detail panel (right side) ─────────────────────────── */}
        {selected && (() => {
          const band = getBand(selected.score);
          const pct  = Math.min(100, (selected.physicians / WHO_MIN) * 100);
          const gap  = WHO_MIN - selected.physicians;
          return (
            <div className="detail-panel">
              <div style={{ padding: '22px 22px 0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 17, color: 'var(--ink,#111827)', marginBottom: 6 }}>{selected.name}</div>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 11px', borderRadius: 20, fontSize: 12.5, fontWeight: 700, color: band.color, background: band.bg }}>
                      <div style={{ width: 7, height: 7, borderRadius: '50%', background: band.dot }} />
                      {band.label} · {selected.score}/100
                    </div>
                  </div>
                  <button onClick={() => setSelected(null)}
                    style={{ fontSize: 19, color: 'var(--ink-3,#6b7280)', background: 'none', border: 'none', cursor: 'pointer', lineHeight: 1, padding: '0 2px', flexShrink: 0 }}>×</button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 14 }}>
                  <div className="mb-stat">
                    <div className="mb-stat-label">Doctors / 10k</div>
                    <div className="mb-stat-val" style={{ color: selected.physicians >= WHO_MIN ? '#15803d' : '#dc2626' }}>
                      {selected.physicians.toFixed(1)}
                    </div>
                    <div className="mb-stat-sub">WHO min: {WHO_MIN}.0</div>
                  </div>
                  <div className="mb-stat">
                    <div className="mb-stat-label">UHC Index</div>
                    <div className="mb-stat-val" style={{ color: getBand(selected.uhc).dot }}>{selected.uhc}</div>
                    <div className="mb-stat-sub">of 100</div>
                  </div>
                  <div className="mb-stat">
                    <div className="mb-stat-label">Hospital beds</div>
                    <div className="mb-stat-val">{selected.beds}</div>
                    <div className="mb-stat-sub">per 10k pop.</div>
                  </div>
                  <div className="mb-stat">
                    <div className="mb-stat-label">Region</div>
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink-2,#374151)', marginTop: 2, lineHeight: 1.3 }}>{selected.region}</div>
                  </div>
                </div>

                <div style={{ marginBottom: 4 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 600, color: 'var(--ink-2,#374151)', marginBottom: 6 }}>
                    <span>Physician coverage vs WHO standard</span>
                    <span style={{ color: pct >= 100 ? '#15803d' : '#dc2626' }}>{pct.toFixed(0)}%</span>
                  </div>
                  <div className="mb-gap-bar">
                    <div className="mb-gap-fill" style={{ width: `${pct}%`, background: pct >= 100 ? '#16a34a' : pct > 50 ? '#ea580c' : '#dc2626' }} />
                  </div>
                </div>

                {gap > 0 ? (
                  <div style={{ marginTop: 12, padding: '10px 13px', background: '#fef2f2', borderRadius: 10, fontSize: 12.5, color: '#991b1b', lineHeight: 1.6 }}>
                    <b>{gap.toFixed(1)} more doctors/10k</b> needed to reach WHO minimum.
                    {selected.score < 25 && <> This is a <b>healthcare crisis zone.</b></>}
                  </div>
                ) : (
                  <div style={{ marginTop: 12, padding: '10px 13px', background: '#f0fdf4', borderRadius: 10, fontSize: 12.5, color: '#15803d', lineHeight: 1.6 }}>
                    ✓ Meets or exceeds WHO physician standard.
                  </div>
                )}
              </div>
            </div>
          );
        })()}

      </div>
      <footer style={{ background: 'var(--teal-dark, #064e3b)', borderTop: '1px solid #065f46', padding: '16px 32px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 999 }}>
        <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)' }}>© 2026 MedBridge — AI Public Health Access platform. Built in compliance with WHO Universal Health Coverage (UHC) indices.</div>
        <div style={{ display: 'flex', gap: 20, fontSize: 12, fontWeight: 600, color: 'rgba(255,255,255,0.8)' }}>
          <span>BBMP NETWORK</span><span style={{ color: 'rgba(255,255,255,0.3)' }}>•</span>
          <span>108 TRANSITS</span><span style={{ color: 'rgba(255,255,255,0.3)' }}>•</span>
          <span>PHC PORTAL SYNC</span>
        </div>
      </footer>
    </div>
  );
}