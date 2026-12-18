// islandComponents.ts 按组件深路径导入，只把用到的几个组件打进包；
// 包里只给入口写了类型，这里把深路径指回入口的同名导出。
declare module 'animal-island-ui/es/components/Button/Button.js' {
    export const Button: typeof import('animal-island-ui').Button;
}
declare module 'animal-island-ui/es/components/Card/Card.js' {
    export const Card: typeof import('animal-island-ui').Card;
}
declare module 'animal-island-ui/es/components/Title/Title.js' {
    export const Title: typeof import('animal-island-ui').Title;
}
declare module 'animal-island-ui/es/components/Switch/Switch.js' {
    export const Switch: typeof import('animal-island-ui').Switch;
}
