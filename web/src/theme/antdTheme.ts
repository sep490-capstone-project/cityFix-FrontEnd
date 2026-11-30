import { ThemeConfig } from 'antd';

export const cityFixTheme: ThemeConfig = {
  token: {
    colorPrimary: '#ea580c',
    colorInfo: '#ea580c',
    colorSuccess: '#059669',
    colorWarning: '#d97706',
    colorError: '#dc2626',

    colorBgBase: '#ffffff',
    colorBgContainer: '#ffffff',
    colorBgElevated: '#ffffff',
    colorBgLayout: '#f8fafc',

    colorBorder: '#e2e8f0',
    colorBorderSecondary: '#f1f5f9',

    colorText: '#0f172a',
    colorTextSecondary: '#64748b',
    colorTextTertiary: '#94a3b8',
    colorTextQuaternary: '#cbd5e1',

    fontSize: 13,
    borderRadius: 12,

    fontFamily:
      "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  },

  components: {
    Button: {
      colorPrimary: '#ea580c',
      algorithm: true,
      borderRadius: 12,
      controlHeight: 36,
      fontWeight: 600,
      fontSize: 12,
    },

    Table: {
      colorBgContainer: '#ffffff',
      headerBg: '#f8fafc',
      headerColor: '#64748b',
      rowHoverBg: '#fff7ed',
      borderColor: '#e2e8f0',
      borderRadius: 16,
      fontSize: 13,
    },

    Select: {
      colorBgContainer: '#ffffff',
      colorBgElevated: '#ffffff',
      colorBorder: '#e2e8f0',
      controlHeight: 36,
      borderRadius: 12,
      fontSize: 13,
    },

    Input: {
      colorBgContainer: '#ffffff',
      colorBorder: '#e2e8f0',
      controlHeight: 36,
      borderRadius: 12,
      fontSize: 13,
    },

    Card: {
      colorBgContainer: '#ffffff',
      colorBorderSecondary: '#e2e8f0',
      borderRadiusLG: 16,
    },

    Modal: {
      contentBg: '#ffffff',
      headerBg: '#ffffff',
      borderRadiusLG: 16,
      titleFontSize: 16,
    },

    Drawer: {
      colorBgElevated: '#ffffff',
    },

    Tag: {
      borderRadiusSM: 8,
    },

    Steps: {
      colorPrimary: '#ea580c',
    },

    Tabs: {
      colorPrimary: '#ea580c',
      itemColor: '#64748b',
      itemHoverColor: '#ea580c',
      itemSelectedColor: '#ea580c',
    },

    Menu: {
      colorBgContainer: '#ffffff',
      itemColor: '#64748b',
      itemHoverColor: '#ea580c',
      itemSelectedColor: '#ea580c',
      itemSelectedBg: '#fff7ed',
    },
  },
};
