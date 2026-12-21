import React from 'react';

/** Choices float over the stage, so dialogue length never moves the cast. */
export function SARDialogueChoices({children}:{children:React.ReactNode}){
    return <div className="sar-dialogue-choices"><div className="sar-dialogue-choices__list" role="group" aria-label="选择回应">{children}</div></div>;
}
