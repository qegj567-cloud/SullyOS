import React, {useState} from 'react';
import Home3DView from './Home3DView';
import HomeDefinitionForm from './HomeDefinitionForm';
import {isHomeDefinition, type HomeDefinition} from './homeDefinition';
import {isScheduleFeatureOn} from '../../utils/scheduleFeature';

type Props = React.ComponentProps<typeof Home3DView> & {onDefinitionChange: (value: HomeDefinition) => void; beforeEnter?: React.ReactNode; onFigures?: () => void; formStyle?: React.CSSProperties};

export default function Home3DEntry({onDefinitionChange, beforeEnter, onFigures, formStyle, ...props}: Props) {
  const [editing, setEditing] = useState(false);
  const definition = props.character?.homeDefinition;
  const saved = isHomeDefinition(definition) ? definition : undefined;
  if (!saved || editing) return <HomeDefinitionForm style={formStyle} value={saved} recommendSchedule={!isScheduleFeatureOn(props.character)} onBack={() => saved ? setEditing(false) : props.onBack()} onSave={value => {onDefinitionChange(value); setEditing(false);}} />;
  if (beforeEnter) return <>{beforeEnter}</>;
  return <div className="relative h-full w-full">
    <Home3DView {...props} onDefinition={()=>setEditing(true)} onFigures={onFigures}/>
  </div>;
}
