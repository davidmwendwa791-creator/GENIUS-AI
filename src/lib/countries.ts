export interface CountryCodeOption {
  code: string;
  country: string;
  iso: string;
}

export const COUNTRY_CODES: CountryCodeOption[] = [
  { code: '+254', country: 'Kenya', iso: 'KE' },
  { code: '+255', country: 'Tanzania', iso: 'TZ' },
  { code: '+256', country: 'Uganda', iso: 'UG' },
  { code: '+250', country: 'Rwanda', iso: 'RW' },
  { code: '+251', country: 'Ethiopia', iso: 'ET' },
  { code: '+234', country: 'Nigeria', iso: 'NG' },
  { code: '+27', country: 'South Africa', iso: 'ZA' },
  { code: '+233', country: 'Ghana', iso: 'GH' },
  { code: '+20', country: 'Egypt', iso: 'EG' },
  { code: '+1', country: 'United States / Canada', iso: 'US' },
  { code: '+44', country: 'United Kingdom', iso: 'GB' },
  { code: '+971', country: 'United Arab Emirates', iso: 'AE' },
  { code: '+91', country: 'India', iso: 'IN' },
  { code: '+49', country: 'Germany', iso: 'DE' },
  { code: '+33', country: 'France', iso: 'FR' },
  { code: '+31', country: 'Netherlands', iso: 'NL' },
  { code: '+61', country: 'Australia', iso: 'AU' },
  { code: '+65', country: 'Singapore', iso: 'SG' },
  { code: '+81', country: 'Japan', iso: 'JP' },
  { code: '+86', country: 'China', iso: 'CN' },
  { code: '+55', country: 'Brazil', iso: 'BR' },
];
