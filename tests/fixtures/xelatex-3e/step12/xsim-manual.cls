\RenewDocumentEnvironment{sourcecode}{}
  {\XSIMgobblechars{2}\XSIMfilewritestart*{\jobname.tmp}}
  {\XSIMfilewritestop\lstinputlisting[style=cnltx]{\jobname.tmp}}
