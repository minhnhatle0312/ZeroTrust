// Syntax validation only; not a browser/rendering or production build result.
const fs=require('node:fs');
const parser=require('../web-a/node_modules/@babel/parser');
for(const file of ['shared/EmployeeProfile.jsx','shared/AvatarEditor.jsx','shared/operations.jsx','shared/admin.jsx','shared/ui.jsx','web-unified/src/Workspace.jsx','web-unified/src/WorkspacePanels.jsx','web-unified/src/Security.jsx','web-unified/src/IncidentWorkspace.jsx','web-unified/src/IncidentEditor.jsx','web-unified/src/App.jsx','web-unified/src/main.jsx','tests/fixtures/unified-ui.jsx','tests/fixtures/profile-ui.jsx']){
 parser.parse(fs.readFileSync(file,'utf8'),{sourceType:'module',plugins:['jsx']});console.log('JSX syntax PASS:',file);
}
